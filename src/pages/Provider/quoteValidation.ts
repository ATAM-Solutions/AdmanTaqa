/**
 * Provider quotation form — pure validation (no React, no I/O) so every rule is unit-tested.
 * Mirrors the backend rules (`quotePricing.service.js`, `quotePaymentTerms.service.js`); the server stays authoritative.
 * Money is compared in integer minor units (BigInt) — never floating point.
 */

export const DURATION_UNITS = ["DAYS", "HOURS"] as const;
export const WARRANTY_UNITS = ["MONTHS", "DAYS"] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];
export type WarrantyUnit = (typeof WARRANTY_UNITS)[number];

/** Job-timeline position of each due condition: installments (in list order) must never move backwards. */
export const TRIGGER_RANK: Record<string, number> = { ON_APPROVAL: 0, ON_JOB_START: 1, ON_COMPLETION_SUBMITTED: 2, ON_JOB_CLOSED: 3 };
export const TRIGGERS = Object.keys(TRIGGER_RANK);
export const START_TRIGGERS = ["ON_APPROVAL", "ON_JOB_START"];
export const MAX_TERMS = 5;

export const ALLOWED_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp"];
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_FILES = 10;
export const MAX_TEXT = 5000;
const MAX_PERIOD = 100000;

export interface QuoteFormValues {
  amount: string;
  currency: string;
  laborCost: string;
  materialCost: string;
  durationValue: string;
  durationUnit: DurationUnit;
  warrantyValue: string;
  warrantyUnit: WarrantyUnit;
  scopeOfWork: string;
  technicalProposal: string;
  notes: string;
}
export interface TermRow { percent: string; trigger: string }

/** `field` is a form field name ("amount", "terms", "terms.2.percent", "files" …); `code` selects the translated message. */
export interface Issue { field: string; code: string; params?: Record<string, string | number> }

export const EMPTY_VALUES: QuoteFormValues = {
  amount: "", currency: "SAR", laborCost: "", materialCost: "", durationValue: "", durationUnit: "DAYS",
  warrantyValue: "", warrantyUnit: "MONTHS", scopeOfWork: "", technicalProposal: "", notes: "",
};

/** Arabic-Indic / Persian digits and separators → ASCII; spaces and thousands separators removed. Display convenience only. */
export function normalizeNumberInput(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/[٬,\s ]/g, "");
}

/** "12.50" → 1250n for decimals=2; null when not a plain non-negative decimal or it has more digits than the currency allows. */
export function toMinor(value: string, decimals: number): bigint | null {
  const s = value.trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) return null;
  return BigInt(m[1] + (frac + "0".repeat(decimals)).slice(0, decimals));
}

const MAX_MONEY_MINOR = 999_999_999_999n;

/** All rules of the form. `decimals` = the selected currency's minor-unit exponent (2 when unknown). */
export function validateQuote(v: QuoteFormValues, terms: TermRow[], decimals: number, opts: { final?: boolean } = {}): Issue[] {
  const final = opts.final !== false;
  const out: Issue[] = [];
  const add = (field: string, code: string, params?: Issue["params"]) => out.push({ field, code, params });

  // currency + money
  if (!v.currency) add("currency", "CURRENCY_REQUIRED");
  const amount = v.amount.trim() === "" ? undefined : toMinor(v.amount, decimals);
  if (v.amount.trim() === "") add("amount", "AMOUNT_REQUIRED");
  else if (amount === null || amount === undefined || amount > MAX_MONEY_MINOR) add("amount", "AMOUNT_INVALID", { decimals });
  else if (amount === 0n) add("amount", "AMOUNT_ZERO");
  const part = (field: "laborCost" | "materialCost"): bigint | null => {
    if (v[field].trim() === "") return 0n;
    const m = toMinor(v[field], decimals);
    if (m === null || m > MAX_MONEY_MINOR) { add(field, "MONEY_INVALID", { decimals }); return null; }
    return m;
  };
  const labor = part("laborCost");
  const material = part("materialCost");
  if (typeof amount === "bigint" && amount > 0n && labor !== null && material !== null && labor + material > amount) {
    add("amount", "TOTAL_BELOW_COMPONENTS");
  }

  // duration (positive whole number of hours/days) and warranty (whole number of days/months, 0 = no warranty); both optional
  const period = (field: "duration" | "warranty", value: string, min: number, unit: string, units: readonly string[]) => {
    if (value.trim() === "") return;
    const n = /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
    if (!Number.isInteger(n) || n < min || n > MAX_PERIOD) add(field, `${field.toUpperCase()}_INVALID`);
    else if (!units.includes(unit)) add(field, `${field.toUpperCase()}_UNIT_INVALID`);
  };
  // duration is required for the FINAL submission (create, submit a draft, submit a revision); a draft may leave it empty
  if (final && v.durationValue.trim() === "") add("duration", "DURATION_REQUIRED");
  period("duration", v.durationValue, 1, v.durationUnit, DURATION_UNITS);
  period("warranty", v.warrantyValue, 0, v.warrantyUnit, WARRANTY_UNITS);

  for (const f of ["scopeOfWork", "technicalProposal", "notes"] as const) {
    if (v[f].length > MAX_TEXT) add(f, "TEXT_TOO_LONG", { max: MAX_TEXT });
  }

  out.push(...validateTerms(terms));
  return out;
}

export function validateTerms(terms: TermRow[]): Issue[] {
  const out: Issue[] = [];
  if (terms.length < 1 || terms.length > MAX_TERMS) out.push({ field: "terms", code: "PAYMENT_TERMS_COUNT_INVALID", params: { max: MAX_TERMS } });
  let sum = 0n;
  let allValid = true;
  terms.forEach((t, i) => {
    const h = toMinor(t.percent, 2);
    if (h === null || h <= 0n || h > 10000n) { out.push({ field: `terms.${i}.percent`, code: "PAYMENT_TERMS_PERCENT_INVALID" }); allValid = false; } else sum += h;
    if (!(t.trigger in TRIGGER_RANK)) { out.push({ field: `terms.${i}.trigger`, code: "PAYMENT_TERMS_TRIGGER_INVALID" }); allValid = false; }
  });
  if (allValid && terms.length > 0) {
    if (sum !== 10000n) out.push({ field: "terms", code: "PAYMENT_TERMS_SUM_INVALID", params: { sum: Number(sum) / 100 } });
    for (let i = 1; i < terms.length; i += 1) {
      if (TRIGGER_RANK[terms[i].trigger] < TRIGGER_RANK[terms[i - 1].trigger]) { out.push({ field: `terms.${i}.trigger`, code: "PAYMENT_TERMS_ORDER_INVALID" }); break; }
    }
    if (!terms.some((t) => START_TRIGGERS.includes(t.trigger))) out.push({ field: "terms", code: "PAYMENT_TERMS_NO_START_INSTALLMENT" });
  }
  return out;
}

/** The sum of the valid percentages typed so far (hundredths-exact), for the running total. */
export function termsSum(terms: TermRow[]): number {
  return Number(terms.reduce((a, t) => a + (toMinor(t.percent, 2) ?? 0n), 0n)) / 100;
}

/** Defaults for a newly added installment: the remaining percentage and the next due condition on the timeline. */
export function nextTermRow(terms: TermRow[]): TermRow {
  const remaining = Math.max(0, Math.round((100 - termsSum(terms)) * 100) / 100);
  const lastRank = terms.length ? TRIGGER_RANK[terms[terms.length - 1].trigger] ?? 0 : 0;
  const trigger = TRIGGERS.find((t) => TRIGGER_RANK[t] >= Math.min(lastRank + (terms.length ? 1 : 0), 3)) ?? "ON_JOB_CLOSED";
  return { percent: remaining > 0 ? String(remaining) : "", trigger };
}

export interface FileLike { name: string; size: number; type: string; lastModified?: number }
/** Stable identity of a picked file: the retry logic and the duplicate check use it. */
export const fileKey = (f: FileLike) => `${f.name}|${f.size}|${f.type}`;

/** Why a picked file must not be added (null when fine). `existing` = files already in the list or already on the draft (`size: -1` = size unknown, compared by name). */
export function validateFile(file: FileLike, existing: { name: string; size: number }[], count: number): Issue | null {
  if (!ALLOWED_FILE_TYPES.includes(file.type)) return { field: "files", code: "QUOTE_ATTACHMENT_TYPE", params: { name: file.name } };
  if (file.size > MAX_FILE_BYTES) return { field: "files", code: "QUOTE_ATTACHMENT_TOO_LARGE", params: { name: file.name, mb: MAX_FILE_BYTES / (1024 * 1024) } };
  if (file.size === 0) return { field: "files", code: "QUOTE_ATTACHMENT_EMPTY", params: { name: file.name } };
  if (existing.some((e) => e.name === file.name && (e.size === -1 || e.size === file.size))) return { field: "files", code: "QUOTE_ATTACHMENT_DUPLICATE", params: { name: file.name } };
  if (count >= MAX_FILES) return { field: "files", code: "QUOTE_ATTACHMENT_LIMIT", params: { max: MAX_FILES } };
  return null;
}

/** The `pricingJson` sent to the API. `labels` render the legacy free-text duration / warranty (older readers and the station view). */
export function buildPricingJson(v: QuoteFormValues, labels: { duration: (n: number, unit: DurationUnit) => string; warranty: (n: number, unit: WarrantyUnit) => string }) {
  const num = (s: string) => Number(s.trim());
  const dur = v.durationValue.trim() !== "";
  const war = v.warrantyValue.trim() !== "";
  return {
    amount: num(v.amount),
    currency: v.currency,
    ...(v.laborCost.trim() ? { laborCost: num(v.laborCost) } : {}),
    ...(v.materialCost.trim() ? { materialCost: num(v.materialCost) } : {}),
    ...(dur ? { durationValue: num(v.durationValue), durationUnit: v.durationUnit, timeline: labels.duration(num(v.durationValue), v.durationUnit) } : {}),
    ...(war ? { warrantyValue: num(v.warrantyValue), warrantyUnit: v.warrantyUnit, warranty: labels.warranty(num(v.warrantyValue), v.warrantyUnit) } : {}),
    ...(v.scopeOfWork.trim() ? { scopeOfWork: v.scopeOfWork.trim() } : {}),
    ...(v.technicalProposal.trim() ? { technicalProposal: v.technicalProposal.trim() } : {}),
    ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
  };
}

export const buildPaymentTerms = (terms: TermRow[]) => terms.map((t, i) => ({ sequence: i + 1, percent: Number(t.percent), trigger: t.trigger }));

/**
 * Server error → form issues. Understands both envelopes: `errors.fields[{field, code}]` (domain rules) and the schema
 * validator's `errors: [{field: "body.paymentTerms.0.percent", message}]` (mapped to a generic, translated message).
 */
export function issuesFromServer(err: { code?: string | null; fields?: { field: string; code: string }[] }): Issue[] {
  const termCode = (c?: string | null) => !!c && c.startsWith("PAYMENT_TERMS_");
  const fromFields = (err.fields ?? []).map((f): Issue => {
    if (f.code === "VALIDATION_FAILED") return { field: f.field.startsWith("body.paymentTerms") ? "terms" : f.field.replace(/^body\.pricingJson\./, ""), code: "VALIDATION_FAILED" };
    if (termCode(f.code)) return { field: "terms", code: f.code };
    const field = f.field === "durationValue" || f.field === "durationUnit" ? "duration" : f.field === "warrantyValue" || f.field === "warrantyUnit" ? "warranty" : f.field;
    return { field, code: f.code };
  });
  if (fromFields.length) return fromFields;
  if (termCode(err.code)) return [{ field: "terms", code: err.code as string }];
  return [];
}

type Json = Record<string, unknown>;
const str = (x: unknown) => (x === undefined || x === null ? "" : String(x));
const DAY_WORDS = /^(day|days|d|يوم|ايام|أيام)$/i, HOUR_WORDS = /^(hour|hours|h|hr|hrs|ساعة|ساعات)$/i;
const MONTH_WORDS = /^(month|months|m|شهر|اشهر|أشهر|شهور)$/i;

/** "3 days" → {3, DAYS}; unknown text → null (the provider re-enters it; nothing is guessed). */
function parsePeriodText(text: unknown, units: Record<string, RegExp>): { value: string; unit: string } | null {
  const m = /^\s*(\d+)\s*([^\d\s]+)\s*$/.exec(normalizeNumberInput(str(text)).replace(/(\d)([^\d])/, "$1 $2"));
  if (!m) return null;
  const unit = Object.keys(units).find((u) => units[u].test(m[2]));
  return unit ? { value: m[1], unit } : null;
}

/** Form values from a stored pricing JSON (a revision / draft). Structured keys win; the legacy free text is read only when it is unambiguous. */
export function valuesFromPricing(pricing: Json | null | undefined): QuoteFormValues {
  const p = pricing ?? {};
  const v: QuoteFormValues = { ...EMPTY_VALUES };
  v.amount = str(p.amount); v.currency = str(p.currency) || "SAR"; v.laborCost = str(p.laborCost); v.materialCost = str(p.materialCost);
  v.scopeOfWork = str(p.scopeOfWork); v.technicalProposal = str(p.technicalProposal); v.notes = str(p.notes);
  if (p.durationValue !== undefined && p.durationValue !== null) { v.durationValue = str(p.durationValue); v.durationUnit = str(p.durationUnit) === "HOURS" ? "HOURS" : "DAYS"; }
  else { const d = parsePeriodText(p.timeline, { DAYS: DAY_WORDS, HOURS: HOUR_WORDS }); if (d) { v.durationValue = d.value; v.durationUnit = d.unit as DurationUnit; } }
  if (p.warrantyValue !== undefined && p.warrantyValue !== null) { v.warrantyValue = str(p.warrantyValue); v.warrantyUnit = str(p.warrantyUnit) === "DAYS" ? "DAYS" : "MONTHS"; }
  else { const w = parsePeriodText(p.warranty, { MONTHS: MONTH_WORDS, DAYS: DAY_WORDS }); if (w) { v.warrantyValue = w.value; v.warrantyUnit = w.unit as WarrantyUnit; } }
  return v;
}

/** Stored pricing may come back as JSON text (older MariaDB drivers). */
export function parsePricing(raw: unknown): Json | null {
  if (!raw) return null;
  if (typeof raw === "string") { try { const o = JSON.parse(raw); return o && typeof o === "object" ? (o as Json) : null; } catch { return null; } }
  return typeof raw === "object" ? (raw as Json) : null;
}

/** Stored installments → form rows ordered by sequence; percent shown without trailing zeros ("40.00" → "40"). */
export function termsFromSaved(list: { sequence?: number; percent?: number | string; trigger?: string }[] | null | undefined): TermRow[] {
  const rows = (list ?? []).slice().sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((t) => ({ percent: String(Number(t.percent)), trigger: t.trigger ?? "ON_APPROVAL" }));
  return rows.length ? rows : [{ percent: "100", trigger: "ON_APPROVAL" }];
}
