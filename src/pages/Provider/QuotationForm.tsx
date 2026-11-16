import { useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Loader2, Paperclip, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/utils";
import ReportAttachmentTile from "@/components/ReportAttachmentTile";
import {
  QuotationApiError,
  createProviderQuote,
  deleteQuoteAttachment,
  fetchCurrencies,
  reviseProviderQuote,
  saveProviderDraft,
  submitDraftQuote,
  uploadQuoteAttachment,
} from "@/api/services/quotationFormService";
import {
  ALLOWED_FILE_TYPES, DURATION_UNITS, EMPTY_VALUES, MAX_TERMS, MAX_TEXT, TRIGGERS, WARRANTY_UNITS,
  buildPaymentTerms, buildPricingJson, fileKey, issuesFromServer, nextTermRow, normalizeNumberInput, parsePricing, termsFromSaved, termsSum, valuesFromPricing,
  validateFile, validateQuote, type DurationUnit, type Issue, type QuoteFormValues, type TermRow, type WarrantyUnit,
} from "./quoteValidation";
import { SubmissionError, runRevision, runSubmission } from "./quoteSubmission";

/** Server codes that have a translated message of their own (everything else falls back to the API message). */
const KNOWN = [
  "QUOTING_CLOSED", "QUOTE_ALREADY_EXISTS", "RFQ_NOT_ASSIGNED", "CURRENCY_UNSUPPORTED", "CURRENCY_REQUIRED",
  "QUOTE_NOT_DRAFT", "QUOTE_ATTACHMENT_LIMIT", "QUOTE_ATTACHMENT_TYPE", "QUOTE_ATTACHMENT_TOO_LARGE",
  "QUOTE_ATTACHMENT_UPLOAD_FAILED", "QUOTE_NOT_REVISABLE", "QUOTE_IS_DRAFT", "QUOTE_ATTACHMENT_LOCKED", "QUOTE_PRICING_REQUIRED", "VALIDATION_FAILED",
] as const;

type SavedPricing = Record<string, unknown> | string | null | undefined;
type SavedTerm = { sequence?: number; percent?: number | string; trigger?: string };
type Props = {
  rfqId: number;
  /** server-computed: may this provider submit now, and if not why */
  quoting: { open?: boolean; canSubmit?: boolean; reason?: string | null; existingQuoteId?: number | null; existingStatus?: string | null } | null | undefined;
  /** An existing DRAFT quotation of this provider (continue: attach files and submit) */
  draft?: {
    id: number;
    attachments?: { id?: number; fileName?: string; fileUrl?: string }[];
    pricingDetails?: SavedPricing;
    quotePaymentTerms?: SavedTerm[];
  } | null;
  /** Edit an existing SUBMITTED / REVISED quotation: prefilled, "Save & submit revision", one API call */
  revise?: {
    id: number;
    status?: string;
    attachments?: { id?: number; fileName?: string; fileUrl?: string }[];
    pricingDetails?: SavedPricing;
    quotePaymentTerms?: SavedTerm[];
  } | null;
  onClose?: () => void;
};

type FileState = "waiting" | "uploading" | "failed" | "stored";

/**
 * Provider quotation form. Pricing, duration, warranty, scope, technical offer, payment schedule and attachments.
 * Rules live in `quoteValidation.ts` (mirrors the backend; the server stays authoritative). The multi-step submission
 * (create → upload files → submit) lives in `quoteSubmission.ts` and is resumable: nothing already saved is created or
 * uploaded twice, and nothing the provider typed is lost when a step fails.
 */
export default function QuotationForm({ rfqId, quoting, draft, revise, onClose }: Props) {
  const { t, i18n } = useTranslation("provider");
  const qc = useQueryClient();
  const busyRef = useRef(false);
  const storedRef = useRef<Set<string>>(new Set());
  const existing = revise ?? draft ?? null;
  const [values, setValues] = useState<QuoteFormValues>(() => (existing ? valuesFromPricing(parsePricing(existing.pricingDetails)) : EMPTY_VALUES));
  const [terms, setTerms] = useState<TermRow[]>(() => (existing ? termsFromSaved(existing.quotePaymentTerms) : [{ percent: "100", trigger: "ON_APPROVAL" }]));
  const [files, setFiles] = useState<File[]>([]);
  const [fileStates, setFileStates] = useState<Record<string, FileState>>({});
  const [localDraftId, setLocalDraftId] = useState<number | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<Issue[]>([]);
  const [fileIssues, setFileIssues] = useState<Issue[]>([]);

  const currencies = useQuery({ queryKey: ["currencies"], queryFn: fetchCurrencies, staleTime: 60 * 60 * 1000, retry: false });
  const decimals = (currencies.data ?? []).find((c) => c.code === values.currency)?.decimals ?? 2;
  const issues = useMemo(() => validateQuote(values, terms, decimals), [values, terms, decimals]);
  const draftIssues = useMemo(() => validateQuote(values, terms, decimals, { final: false }), [values, terms, decimals]);
  const draftId = revise ? null : (draft?.id ?? localDraftId);
  const mode: "new" | "draft" | "revise" = revise ? "revise" : draftId ? "draft" : "new";
  const savedFiles = (revise ?? draft)?.attachments ?? [];

  const msg = (i: Issue) => t(`quoteForm.validation.${i.code}`, { ...(i.params ?? {}), defaultValue: i.code });
  const visible = (field: string) => attempted || touched.has(field.split(".")[0]) || touched.has(field);
  const errorsFor = (field: string): Issue[] => [...serverIssues, ...issues].filter((i) => i.field === field && visible(field) || (serverIssues.includes(i) && i.field === field));
  const touch = (field: string) => setTouched((p) => (p.has(field) ? p : new Set(p).add(field)));
  const edit = <K extends keyof QuoteFormValues>(k: K, v: QuoteFormValues[K]) => { setValues((p) => ({ ...p, [k]: v })); setServerIssues([]); setProblem(null); };
  const editTerm = (i: number, patch: Partial<TermRow>) => { setTerms((p) => p.map((x, j) => (j === i ? { ...x, ...patch } : x))); setServerIssues([]); setProblem(null); };

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["provider-rfq"] });
    await qc.invalidateQueries({ queryKey: ["provider-rfq", String(rfqId)] });
  };

  const explain = (e: unknown) => {
    const err = e as QuotationApiError;
    const known = KNOWN.find((c) => c === err.code);
    if (err.code === "QUOTE_PRICING_INVALID" || err.code?.startsWith("PAYMENT_TERMS_")) return t("quoteForm.fix");
    return known ? t(`quoteForm.errors.${known}`) : getApiErrorMessage(e, t("quoteForm.errors.generic"));
  };

  const setState = (key: string, s: FileState) => setFileStates((p) => ({ ...p, [key]: s }));
  const [removing, setRemoving] = useState<number | null>(null);
  const removeSaved = useMutation({
    mutationFn: async (attachmentId: number) => { const qid = (revise?.id ?? draftId) as number; await deleteQuoteAttachment(rfqId, qid, attachmentId); },
    onSuccess: async () => { toast.success(t("quoteForm.revise.fileRemoved")); setRemoving(null); setFileIssues([]); await refresh(); },
    onError: async (e) => { setRemoving(null); setProblem(explain(e)); await refresh(); },
  });

  const send = useMutation({
    mutationFn: async (finalize: boolean) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      try {
        const unit = (k: string, n: number) => t(`quoteForm.units.${k}`, { count: n });
        const pricingJson = buildPricingJson(values, {
          duration: (n, u: DurationUnit) => t("quoteForm.durationText", { value: n, unit: unit(u, n) }),
          warranty: (n, u: WarrantyUnit) => (n === 0 ? t("quoteForm.noWarranty") : t("quoteForm.durationText", { value: n, unit: unit(u, n) })),
        });
        const paymentTerms = buildPaymentTerms(terms);
        if (revise || (draftId && !finalize)) {
          // revision of a submitted quotation, or "save changes" of an existing draft: upload new files, then ONE save call
          const quoteId = (revise?.id ?? draftId) as number;
          await runRevision<File>({
            quoteId, files, stored: storedRef.current, onStored: (k) => setState(k, "stored"),
            deps: {
              upload: async (id, file) => { setState(fileKey(file), "uploading"); await uploadQuoteAttachment(rfqId, id, file); },
              revise: (id) => (revise ? reviseProviderQuote(id, { pricingJson, paymentTerms }) : saveProviderDraft(id, { pricingJson, paymentTerms })),
            },
          });
          return { id: quoteId, submitted: Boolean(revise) };
        }
        return await runSubmission<File>({
          draftId, files, stored: storedRef.current, finalize,
          onCreated: (id) => setLocalDraftId(id),
          onStored: (k) => setState(k, "stored"),
          deps: {
            create: (submit) => createProviderQuote(rfqId, { pricingJson, paymentTerms, submit }),
            upload: async (id, file) => { setState(fileKey(file), "uploading"); await uploadQuoteAttachment(rfqId, id, file); },
            submitDraft: (id) => submitDraftQuote(id, { pricingJson, paymentTerms }),
          },
        });
      } finally {
        busyRef.current = false;
      }
    },
    onSuccess: async (r) => {
      if (!r) return;
      toast.success(revise ? t("quoteForm.revise.saved") : r.submitted ? t("quoteForm.submitted") : t("quoteForm.draftSaved"));
      setFiles([]); setFileStates({}); storedRef.current = new Set(); if (r.submitted) setLocalDraftId(null); setProblem(null); setServerIssues([]);
      await refresh();
      if (revise) onClose?.();
    },
    onError: async (e) => {
      const se = e instanceof SubmissionError ? e : null;
      const cause = se ? se.cause : e;
      if (se?.quoteId != null) setLocalDraftId(se.quoteId);
      if (se?.stage === "upload" && se.fileKey) {
        setState(se.fileKey, "failed");
        const name = files.find((f) => fileKey(f) === se.fileKey)?.name ?? "";
        setProblem(t("quoteForm.errors.uploadStage", { name, reason: explain(cause) }));
      } else {
        setProblem(explain(cause));
        setServerIssues(issuesFromServer(cause as QuotationApiError));
      }
      toast.error(explain(cause));
      // 409/403/404: our view is stale; a draft may also exist now (create worked, a later step failed): reload either way
      await refresh();
    },
  });

  const focusFirst = (list: Issue[]) => {
    const first = list[0]?.field;
    if (!first) return;
    const id = first === "duration" ? "q-durationValue" : first === "warranty" ? "q-warrantyValue" : /^terms\.\d+\./.test(first) ? `q-term-${first.split(".")[1]}-${first.split(".")[2]}` : first === "terms" ? "q-terms" : `q-${first}`;
    document.getElementById(id)?.focus();
  };
  const submit = (finalize = true) => {
    setAttempted(true);
    const list = finalize ? issues : draftIssues;
    if (list.length > 0) { setProblem(t("quoteForm.fix")); focusFirst(list); return; }
    send.mutate(finalize);
  };

  const addFiles = (picked: File[]) => {
    const accepted: File[] = []; const rejected: Issue[] = [];
    const serverFiles = savedFiles.map((a) => ({ name: a.fileName ?? "", size: -1 }));
    for (const f of picked) {
      const existing = [...files, ...accepted, ...serverFiles];
      const why = validateFile(f, existing, existing.length);
      if (why) rejected.push(why); else accepted.push(f);
    }
    setFileIssues(rejected);
    if (accepted.length) setFiles((p) => [...p, ...accepted]);
  };
  const removeFile = (i: number) => {
    const f = files[i]; if (!f) return;
    storedRef.current.delete(fileKey(f));
    setFiles(files.filter((_, j) => j !== i));
    setFileStates((p) => { const n = { ...p }; delete n[fileKey(f)]; return n; });
  };

  if (mode === "new" && quoting && quoting.canSubmit === false) {
    return (
      <Card data-testid="quote-form-unavailable">
        <CardContent className="py-4 text-sm text-muted-foreground">
          {quoting.reason === "QUOTING_CLOSED" ? t("quoteForm.closed") : quoting.reason === "QUOTE_ALREADY_EXISTS" ? t("quoteForm.alreadyExists") : t("quoteForm.unavailable")}
        </CardContent>
      </Card>
    );
  }

  const picker = (
    <FilePicker files={files} states={fileStates} issues={fileIssues} onPick={addFiles} onRemove={removeFile} t={t} msg={msg} disabled={send.isPending} />
  );
  const banner = problem ? (
    <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert" data-testid="quote-error">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{problem}
    </p>
  ) : null;

  // ── New quotation ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  const currencyName = (c: { code: string; nameEn: string; nameAr: string }) => (i18n.language.startsWith("ar") ? c.nameAr : c.nameEn);
  const sum = termsSum(terms);
  const sumOk = Math.abs(sum - 100) < 1e-9;
  const termIssue = (field: string) => errorsFor(field)[0];

  const num = (k: "amount" | "laborCost" | "materialCost", label: string, required = false, hint?: string) => (
    <Field id={`q-${k}`} label={label} required={required} hint={hint} error={errorsFor(k)[0] ? msg(errorsFor(k)[0]) : undefined} t={t}>
      <Input id={`q-${k}`} dir="ltr" {...numberProps("any")} autoComplete="off" value={values[k]} disabled={send.isPending}
        onChange={(e) => edit(k, normalizeNumberInput(e.target.value))} onBlur={() => touch(k)}
        aria-invalid={!!errorsFor(k)[0]} aria-required={required} aria-describedby={describedBy(`q-${k}`, !!hint, !!errorsFor(k)[0])} className="h-11" />
    </Field>
  );
  const area = (k: "scopeOfWork" | "technicalProposal" | "notes") => (
    <Field id={`q-${k}`} label={t(`quoteForm.fields.${k}`)} error={errorsFor(k)[0] ? msg(errorsFor(k)[0]) : undefined} t={t}>
      <Textarea id={`q-${k}`} dir="auto" value={values[k]} maxLength={MAX_TEXT} disabled={send.isPending} onChange={(e) => edit(k, e.target.value)} onBlur={() => touch(k)}
        aria-invalid={!!errorsFor(k)[0]} aria-describedby={describedBy(`q-${k}`, false, !!errorsFor(k)[0])} />
    </Field>
  );
  const period = (kind: "duration" | "warranty") => {
    const v = kind === "duration" ? "durationValue" : "warrantyValue";
    const u = kind === "duration" ? "durationUnit" : "warrantyUnit";
    const units: readonly string[] = kind === "duration" ? DURATION_UNITS : WARRANTY_UNITS;
    const e = errorsFor(kind)[0];
    return (
      <Field id={`q-${v}`} required={kind === "duration"} label={t(kind === "duration" ? "quoteForm.fields.duration" : "quoteForm.fields.warrantyPeriod")} hint={t(kind === "duration" ? "quoteForm.fields.durationHint" : "quoteForm.fields.warrantyHint")} error={e ? msg(e) : undefined} t={t}>
        <div className="flex gap-2">
          <Input id={`q-${v}`} dir="ltr" {...numberProps("1", kind === "duration" ? 1 : 0)} autoComplete="off" value={values[v]} disabled={send.isPending} className="h-11 min-w-0 flex-1"
            onChange={(ev) => edit(v, normalizeNumberInput(ev.target.value))} onBlur={() => touch(kind)} aria-invalid={!!e} aria-describedby={describedBy(`q-${v}`, true, !!e)} />
          <select id={`q-${u}`} aria-label={t("quoteForm.fields.unit")} className="h-11 w-32 rounded-md border bg-background px-2 text-sm" value={values[u]} disabled={send.isPending}
            onChange={(ev) => edit(u, ev.target.value as never)} onBlur={() => touch(kind)}>
            {units.map((x) => <option key={x} value={x}>{t(`quoteForm.units.${x}`)}</option>)}
          </select>
        </div>
      </Field>
    );
  };

  const currencyErr = errorsFor("currency")[0];
  const termsErr = errorsFor("terms")[0];
  return (
    <Card data-testid="quote-form">
      <CardHeader><CardTitle className="text-base">{mode === "revise" ? t("quoteForm.revise.title", { id: revise?.id }) : mode === "draft" ? t("quoteForm.draftTitle") : t("quoteForm.title")}</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {mode === "revise" ? <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground" data-testid="revise-hint">{t("quoteForm.revise.hint")}</p> : null}
        {mode === "draft" ? <p className="text-sm text-muted-foreground" data-testid="draft-hint">{localDraftId && !draft ? t("quoteForm.draft.resume") : t("quoteForm.draftHint")}</p> : null}
        <p className="text-xs text-muted-foreground">{t("quoteForm.requiredNote")}</p>
        {banner}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {num("amount", t("quoteForm.fields.amount"), true, t("quoteForm.fields.amountHint"))}
          <Field id="q-currency" label={t("quoteForm.fields.currency")} required error={currencyErr ? msg(currencyErr) : undefined} t={t}>
            {currencies.isError ? (
              <p className="text-xs text-destructive" role="alert">{t("quoteForm.currenciesFailed")} <button type="button" className="underline" onClick={() => currencies.refetch()}>{t("quoteForm.retry")}</button></p>
            ) : (
              <select id="q-currency" data-testid="quote-currency" className="h-11 w-full rounded-md border bg-background px-3 text-sm" value={values.currency} disabled={send.isPending}
                onChange={(e) => edit("currency", e.target.value)} onBlur={() => touch("currency")} aria-required aria-invalid={!!currencyErr}>
                {(currencies.data ?? []).length === 0 ? <option value="SAR">SAR</option> : null}
                {(currencies.data ?? []).map((c) => <option key={c.code} value={c.code}>{c.code} — {currencyName(c)}</option>)}
              </select>
            )}
          </Field>
          {num("laborCost", t("quoteForm.fields.laborCost"))}
          {num("materialCost", t("quoteForm.fields.materialCost"))}
          {period("duration")}
          {period("warranty")}
        </div>
        {area("scopeOfWork")}
        {area("technicalProposal")}
        {area("notes")}

        <fieldset className="space-y-2" aria-describedby="q-terms-hint">
          <legend className="text-sm font-medium">{t("quoteForm.terms.title")} <span className="text-destructive" aria-hidden>*</span></legend>
          <p id="q-terms-hint" className="text-xs text-muted-foreground">{t("quoteForm.terms.hint")}</p>
          <input id="q-terms" className="sr-only" tabIndex={-1} aria-hidden readOnly value="" />
          {terms.map((term, i) => {
            const pe = termIssue(`terms.${i}.percent`); const te = termIssue(`terms.${i}.trigger`);
            return (
              <div key={i} className="flex flex-col gap-2 rounded-md border p-2 sm:flex-row sm:items-start" data-testid="quote-term">
                <div className="w-full space-y-1 sm:w-32">
                  <Label htmlFor={`q-term-${i}-percent`} className="text-xs">{t("quoteForm.terms.percent")} %</Label>
                  <Input id={`q-term-${i}-percent`} dir="ltr" {...numberProps("any")} autoComplete="off" value={term.percent} disabled={send.isPending} className="h-11"
                    onChange={(e) => editTerm(i, { percent: normalizeNumberInput(e.target.value) })} onBlur={() => touch("terms")} aria-invalid={!!pe} aria-describedby={pe ? `q-term-${i}-percent-err` : undefined} />
                  {pe ? <p id={`q-term-${i}-percent-err`} className="text-xs text-destructive" role="alert">{msg(pe)}</p> : null}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <Label htmlFor={`q-term-${i}-trigger`} className="text-xs">{t("quoteForm.terms.when")}</Label>
                  <select id={`q-term-${i}-trigger`} className="h-11 w-full rounded-md border bg-background px-3 text-sm" value={term.trigger} disabled={send.isPending}
                    onChange={(e) => editTerm(i, { trigger: e.target.value })} onBlur={() => touch("terms")} aria-invalid={!!te} aria-describedby={te ? `q-term-${i}-trigger-err` : undefined}>
                    {TRIGGERS.map((tr) => <option key={tr} value={tr}>{t(`rfqDetail.paymentTriggers.${tr}`, { defaultValue: tr })}</option>)}
                  </select>
                  {te ? <p id={`q-term-${i}-trigger-err`} className="text-xs text-destructive" role="alert">{msg(te)}</p> : null}
                </div>
                {terms.length > 1 ? (
                  <Button type="button" size="icon" variant="ghost" className="h-11 w-11 self-end sm:self-end" aria-label={t("quoteForm.terms.remove")} disabled={send.isPending}
                    onClick={() => { setTerms((p) => p.filter((_, j) => j !== i)); setServerIssues([]); }}><Trash2 className="h-4 w-4" /></Button>
                ) : null}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            {terms.length < MAX_TERMS ? (
              <Button type="button" size="sm" variant="outline" disabled={send.isPending} onClick={() => { setTerms((p) => [...p, nextTermRow(p)]); setServerIssues([]); }}>
                <Plus className="me-1 h-4 w-4" />{t("quoteForm.terms.add")}
              </Button>
            ) : null}
            <span className={`text-xs ${sumOk ? "text-muted-foreground" : "text-destructive"}`} data-testid="quote-terms-sum" aria-live="polite">
              {t("quoteForm.terms.sum", { sum })}{!sumOk && sum < 100 ? ` · ${t("quoteForm.terms.remaining", { rest: Math.round((100 - sum) * 100) / 100 })}` : ""}
            </span>
          </div>
          {termsErr ? <p className="text-xs text-destructive" role="alert" data-testid="quote-terms-error">{msg(termsErr)}</p> : null}
        </fieldset>

        {mode !== "new" ? (
          savedFiles.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="draft-no-attachments">{t("quoteForm.noAttachments")}</p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("quoteForm.revise.existingFiles")}</p>
              <ul className="flex flex-wrap gap-3" data-testid="draft-attachments">
                {savedFiles.map((a, i) => (
                  <li key={a.id ?? i} className="space-y-1">
                    <ReportAttachmentTile attachment={{ id: a.id ?? i, fileUrl: a.fileUrl ?? "", fileType: /\.(png|jpe?g|gif|webp)$/i.test(a.fileUrl ?? "") ? "IMAGE" : "PDF", caption: a.fileName ?? null }} />
                    <p className="max-w-[8rem] truncate text-xs" dir="auto" title={a.fileName}>{a.fileName}</p>
                    {a.id != null ? (
                      removing === a.id ? (
                        <p className="flex flex-wrap items-center gap-1 text-xs" role="group" aria-label={t("quoteForm.revise.removeConfirm")}>
                          <span>{t("quoteForm.revise.removeConfirm")}</span>
                          <Button type="button" size="sm" variant="destructive" className="h-8" disabled={removeSaved.isPending} data-testid="file-remove-yes" onClick={() => removeSaved.mutate(a.id as number)}>{t("quoteForm.revise.removeYes")}</Button>
                          <Button type="button" size="sm" variant="ghost" className="h-8" disabled={removeSaved.isPending} onClick={() => setRemoving(null)}>{t("quoteForm.revise.cancel")}</Button>
                        </p>
                      ) : (
                        <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" disabled={send.isPending || removeSaved.isPending} data-testid="file-remove" onClick={() => setRemoving(a.id as number)}>
                          <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden />{t("quoteForm.removeFile")}
                        </Button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("quoteForm.revise.filesKept")}</p>
            </div>
          )
        ) : null}
        {picker}

        <div className="flex flex-wrap gap-2">
          <Button disabled={send.isPending} onClick={() => submit(true)} data-testid={mode === "draft" ? "quote-submit-draft" : "quote-submit"} className="h-11 w-full sm:w-auto">
            {send.isPending ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{t("quoteForm.submitting")}</> : mode === "revise" ? t("quoteForm.revise.submit") : t("quoteForm.submit")}
          </Button>
          {mode !== "revise" ? (
            <Button type="button" variant="outline" disabled={send.isPending} onClick={() => submit(false)} data-testid="quote-save-draft" className="h-11 w-full sm:w-auto">{mode === "draft" ? t("quoteForm.saveDraftChanges") : t("quoteForm.saveDraft")}</Button>
          ) : null}
          {mode === "revise" ? (
            <Button type="button" variant="ghost" disabled={send.isPending} onClick={() => onClose?.()} data-testid="quote-revise-cancel" className="h-11 w-full sm:w-auto">{t("quoteForm.revise.cancel")}</Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Numeric fields are real number inputs (numeric keypad, no letters, no negatives): money, duration, warranty and percentages.
 * 'e', '+' and '-' are blocked and the mouse wheel cannot change the value. The validators still check precision and ranges.
 */
const numberProps = (step: string, min = 0) => ({
  type: "number" as const,
  inputMode: step === "1" ? ("numeric" as const) : ("decimal" as const),
  min,
  step,
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault(); },
  onWheel: (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur(),
});

const describedBy = (id: string, hint: boolean, error: boolean) => [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;

function Field({ id, label, required, hint, error, t, children }: { id: string; label: string; required?: boolean; hint?: string; error?: string; t: (k: string) => string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>
        {label}
        {required ? <><span className="text-destructive" aria-hidden> *</span><span className="sr-only"> ({t("quoteForm.required")})</span></> : null}
      </Label>
      {children}
      {hint ? <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p id={`${id}-err`} className="text-xs text-destructive" role="alert" data-testid={`error-${id}`}>{error}</p> : null}
    </div>
  );
}

function FilePicker({ files, states, issues, onPick, onRemove, t, msg, disabled }: {
  files: File[]; states: Record<string, FileState>; issues: Issue[]; onPick: (f: File[]) => void; onRemove: (i: number) => void;
  t: (k: string, o?: Record<string, unknown>) => string; msg: (i: Issue) => string; disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm underline">
        <Paperclip className="h-4 w-4" aria-hidden />
        {t("quoteForm.attach")}
        <input type="file" multiple accept={ALLOWED_FILE_TYPES.join(",")} className="sr-only" data-testid="quote-files" disabled={disabled}
          onChange={(e) => { onPick(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </label>
      <p className="text-xs text-muted-foreground">{t("quoteForm.files.hint")}</p>
      {issues.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-destructive" role="alert" data-testid="quote-file-errors">{issues.map((i, k) => <li key={k} dir="auto">{msg(i)}</li>)}</ul>
      ) : null}
      {files.length > 0 ? (
        <ul className="space-y-1 text-sm" data-testid="quote-file-list" aria-label={t("quoteForm.draft.pending")}>
          {files.map((file, i) => {
            const st = states[fileKey(file)] ?? "waiting";
            return (
              <li key={`${file.name}-${i}`} className="flex items-center justify-between gap-2">
                <span dir="auto" className="min-w-0 truncate">{file.name}</span>
                <span className={`flex shrink-0 items-center gap-1 text-xs ${st === "failed" ? "text-destructive" : "text-muted-foreground"}`} data-testid={`file-state-${st}`}>
                  {st === "stored" ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : st === "uploading" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : st === "failed" ? <AlertCircle className="h-3.5 w-3.5" aria-hidden /> : null}
                  {t(`quoteForm.draft.${st}`)}
                </span>
                {st !== "stored" ? (
                  <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={t("quoteForm.removeFile")} disabled={disabled} onClick={() => onRemove(i)}><Trash2 className="h-4 w-4" /></Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
