import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { History, Info, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/context/AuthContext";
import { fetchQuoteRevisions } from "@/api/services/quotationFormService";
import QuotationForm from "./QuotationForm";
import { parsePricing } from "./quoteValidation";

/** Statuses a provider may still revise (the server's rule: SUBMITTED or REVISED, i.e. not yet selected / rejected / withdrawn). */
export const REVISABLE = ["SUBMITTED", "REVISED"];
export const REVISE_PERMISSION = "provider.quotes.revise";

type SavedTerm = { sequence?: number; percent?: number | string; trigger?: string };
export interface RevisableQuote {
  id: number;
  status?: string;
  attachments?: { id?: number; fileName?: string; fileUrl?: string }[];
  pricingDetails?: Record<string, unknown> | string | null;
  quotePaymentTerms?: SavedTerm[];
}

/** Why a quotation cannot be edited right now (null when it can). Pure so it is unit-tested. */
export function reviseBlockedReason(status: string | undefined, canRevise: boolean): "NO_PERMISSION" | "SELECTED" | "REJECTED" | "WITHDRAWN" | "DRAFT" | "OTHER" | null {
  if (!REVISABLE.includes(status ?? "")) {
    return status === "SELECTED" || status === "REJECTED" || status === "WITHDRAWN" || status === "DRAFT" ? status : "OTHER";
  }
  return canRevise ? null : "NO_PERMISSION";
}

/**
 * "Edit quotation" for one of the provider's own quotations: when and why editing is allowed, the edit form (prefilled), and the
 * revision history. The provider never sees the internal submit:false / submit:true transitions: the form makes ONE call.
 * Ownership is enforced by the server (a quotation of another company is not returned here at all).
 */
export default function QuoteRevisionPanel({ rfqId, quote }: { rfqId: number; quote: RevisableQuote }) {
  const { t, i18n } = useTranslation("provider");
  const { hasPermission } = useAuth();
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const blocked = reviseBlockedReason(quote.status, hasPermission(REVISE_PERMISSION));
  const history = useQuery({ queryKey: ["provider-quote-revisions", quote.id], queryFn: () => fetchQuoteRevisions(quote.id), enabled: showHistory, retry: false });
  const date = (s?: string | null) => (s ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(s)) : "—");

  if (quote.status === "DRAFT") return null; // a draft is completed in the form above

  return (
    <div className="mt-2 space-y-3 border-t border-muted/50 pt-2" data-testid="quote-revision-panel">
      {editing && !blocked ? (
        <QuotationForm
          rfqId={rfqId}
          quoting={null}
          revise={{ id: quote.id, status: quote.status, attachments: quote.attachments, pricingDetails: quote.pricingDetails, quotePaymentTerms: quote.quotePaymentTerms }}
          onClose={() => { setEditing(false); setShowHistory(false); }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {blocked === null ? (
            <>
              <Button size="sm" onClick={() => setEditing(true)} data-testid="quote-edit" className="min-h-10"><Pencil className="me-1 h-4 w-4" />{t("quoteForm.revise.edit")}</Button>
              <span className="flex items-center gap-1 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5" aria-hidden />{t("quoteForm.revise.allowed")}</span>
            </>
          ) : (
            <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="quote-edit-blocked" data-reason={blocked}><Info className="h-3.5 w-3.5 shrink-0" aria-hidden />{t(`quoteForm.revise.denied.${blocked}`)}</p>
          )}
          <Button size="sm" variant="ghost" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory} data-testid="quote-history-toggle" className="min-h-10"><History className="me-1 h-4 w-4" />{t("quoteForm.revise.history.title")}</Button>
        </div>
      )}

      {showHistory && !editing ? (
        <section aria-label={t("quoteForm.revise.history.title")} data-testid="quote-history" className="space-y-2 text-sm">
          {history.isLoading ? <p className="text-muted-foreground">{t("quoteForm.revise.history.loading")}</p> : null}
          {history.isError ? <p className="text-destructive" role="alert">{t("quoteForm.revise.history.error")}</p> : null}
          {history.data && history.data.revisions.length === 0 ? <p className="text-muted-foreground">{t("quoteForm.revise.history.empty")}</p> : null}
          <ol className="space-y-2">
            {(history.data?.revisions ?? []).map((r) => {
              const p = parsePricing(r.pricingJson) ?? {};
              const replaced = (history.data?.events ?? []).some((e) => e.version === r.version && e.paymentTermsReplaced);
              const dur = p.durationValue != null ? `${String(p.durationValue)} ${t(`quoteForm.units.${String(p.durationUnit)}`, { defaultValue: String(p.durationUnit ?? "") })}` : (p.timeline ? String(p.timeline) : "—");
              return (
                <li key={r.id} className="rounded-md border p-2" data-testid="quote-history-item">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t("quoteForm.revise.history.version", { n: r.version })}</span>
                    {r.version === (history.data?.latestRevisionVersion ?? history.data?.revisions[0]?.version) ? <Badge variant="default">{t("quoteForm.revise.history.current")}</Badge> : null}
                    <span className="text-xs text-muted-foreground" dir="ltr">{date(r.submittedAt)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground" dir="auto">
                    {t("quoteForm.revise.history.amount")}: {p.amount != null ? `${String(p.amount)} ${String(p.currency ?? "")}` : "—"} · {t("quoteForm.revise.history.duration")}: {dur}
                  </p>
                  {replaced ? <p className="text-xs text-amber-700 dark:text-amber-400">{t("quoteForm.revise.history.termsReplaced")}</p> : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
