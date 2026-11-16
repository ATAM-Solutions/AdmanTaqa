import axiosInstance from "@/api/config";

export interface CurrencyOption {
  code: string;
  nameEn: string;
  nameAr: string;
  symbol: string;
  /** ISO-4217 minor-unit digits (SAR 2, OMR/KWD/BHD 3, JPY 0): the most decimals an amount in this currency may have. */
  decimals?: number;
}

/** Supported currencies (GET /api/meta/currencies) — the form renders a selector, never free text. */
export async function fetchCurrencies(): Promise<CurrencyOption[]> {
  const res = await axiosInstance.get<{ data?: CurrencyOption[] }>("meta/currencies");
  return Array.isArray(res.data?.data) ? res.data.data : [];
}

export interface QuotePricingInput {
  amount: number;
  currency: string;
  laborCost?: number;
  materialCost?: number;
  /** structured duration / warranty (additive); the free-text `timeline` / `warranty` below stay for older readers */
  durationValue?: number;
  durationUnit?: "HOURS" | "DAYS";
  warrantyValue?: number;
  warrantyUnit?: "DAYS" | "MONTHS";
  timeline?: string;
  warranty?: string;
  scopeOfWork?: string;
  technicalProposal?: string;
  notes?: string;
}

export interface QuoteTermInput {
  sequence: number;
  percent: number;
  trigger: string;
}

/** Error with the server's stable code/status so the form can show a translated, specific message. */
export class QuotationApiError extends Error {
  code: string | null;
  status: number | null;
  fields: { field: string; code: string }[];
  constructor(message: string, code: string | null, status: number | null, fields: { field: string; code: string }[]) {
    super(message);
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

type ApiBody = { message?: string; code?: string; errors?: { fields?: { field: string; code: string }[] } | { field?: string; message?: string }[] | null };

const toError = (err: unknown): QuotationApiError => {
  const r = err as { response?: { status?: number; data?: ApiBody }; message?: string };
  const errs = r.response?.data?.errors;
  // two server envelopes: `errors.fields[{field, code}]` (domain rules) and `errors[{field, message}]` (schema validator)
  const fields = Array.isArray(errs)
    ? errs.map((e) => ({ field: String(e?.field ?? ""), code: "VALIDATION_FAILED" }))
    : Array.isArray(errs?.fields) ? errs.fields : [];
  return new QuotationApiError(
    r.response?.data?.message ?? r.message ?? "Request failed",
    typeof r.response?.data?.code === "string" ? r.response.data.code : Array.isArray(errs) ? "VALIDATION_FAILED" : null,
    r.response?.status ?? null,
    fields
  );
};

export async function createProviderQuote(
  rfqId: number | string,
  body: { pricingJson: QuotePricingInput; paymentTerms: QuoteTermInput[]; submit: boolean }
): Promise<{ id: number; status: string }> {
  try {
    const res = await axiosInstance.post<{ data: { id: number; status: string } }>(`provider/rfqs/${rfqId}/quotes`, body);
    return res.data.data;
  } catch (e) {
    throw toError(e);
  }
}

export async function uploadQuoteAttachment(rfqId: number | string, quoteId: number | string, file: File): Promise<void> {
  try {
    const form = new FormData();
    form.append("file", file);
    await axiosInstance.post(`provider/rfqs/${rfqId}/quotes/${quoteId}/attachments`, form);
  } catch (e) {
    throw toError(e);
  }
}

/** Final submission of a draft; with a body the draft's pricing/payment schedule are replaced (a draft was never submitted). */
export async function submitDraftQuote(quoteId: number | string, body?: { pricingJson: QuotePricingInput; paymentTerms: QuoteTermInput[] }): Promise<void> {
  try {
    await axiosInstance.patch(`provider/quotes/${quoteId}`, { ...(body ?? {}), submit: true });
  } catch (e) {
    throw toError(e);
  }
}

/** "Save changes" on a DRAFT: `submit:false`; the draft stays a draft, nothing submission-only is required. */
export async function saveProviderDraft(quoteId: number | string, body: { pricingJson: QuotePricingInput; paymentTerms: QuoteTermInput[] }): Promise<void> {
  try {
    await axiosInstance.patch(`provider/quotes/${quoteId}`, { ...body, submit: false });
  } catch (e) {
    throw toError(e);
  }
}

/** Remove a file from a quotation that is still editable (DRAFT / SUBMITTED / REVISED). The server keeps the stored file and an audit record. */
export async function deleteQuoteAttachment(rfqId: number | string, quoteId: number | string, attachmentId: number | string): Promise<void> {
  try {
    await axiosInstance.delete(`provider/rfqs/${rfqId}/quotes/${quoteId}/attachments/${attachmentId}`);
  } catch (e) {
    throw toError(e);
  }
}

/**
 * "Save & submit revision": ONE call. The server keeps a SUBMITTED quotation SUBMITTED (new version) — the screen never exposes
 * the internal submit:false / submit:true alternation the mobile app uses.
 */
export async function reviseProviderQuote(quoteId: number | string, body: { pricingJson: QuotePricingInput; paymentTerms: QuoteTermInput[] }): Promise<void> {
  try {
    await axiosInstance.patch(`provider/quotes/${quoteId}`, { ...body, submit: true });
  } catch (e) {
    throw toError(e);
  }
}

export interface QuoteRevisionHistory {
  id: number;
  status: string;
  version: number;
  /** number of the newest stored revision (the quotation `version` also moves when only its files change) */
  latestRevisionVersion?: number | null;
  revision: { allowed: boolean; reason: string | null };
  revisions: { id: number; version: number; submittedAt?: string | null; pricingJson: Record<string, unknown> | null }[];
  events: { at: string; userId: number | null; version: number | null; submitted: boolean | null; paymentTermsReplaced: boolean }[];
}

export async function fetchQuoteRevisions(quoteId: number | string): Promise<QuoteRevisionHistory> {
  const res = await axiosInstance.get<{ data: QuoteRevisionHistory }>(`provider/quotes/${quoteId}/revisions`);
  return res.data.data;
}
