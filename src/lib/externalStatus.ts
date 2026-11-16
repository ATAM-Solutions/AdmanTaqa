/**
 * Display-only labels for raw external-maintenance statuses (request, job order, quotation). The API values are never changed or
 * translated in the data layer: only what a page prints. Unknown values fall back to the raw code, so a new backend status shows
 * up untranslated instead of breaking the page.
 */
export const EXTERNAL_STATUS_KEYS = [
  "SUBMITTED_BY_STATION", "TRIAGED_BY_OPERATOR", "SENT_TO_PROVIDERS", "QUOTING_OPEN", "AWAITING_PROVIDER_QUOTE", "QUOTES_RECEIVED", "QUOTE_SELECTED",
  "AWAITING_PAYMENT", "CREATED", "ACTIVE", "IN_PROGRESS", "IN_EXECUTION", "WAITING_PARTS", "UNDER_REVIEW", "REWORK_REQUIRED", "SUSPENDED",
  "COMPLETED_BY_TECHNICIAN", "AWAITING_PROVIDER_MANAGER_REVIEW", "AWAITING_MAINTENANCE_MANAGER_REVIEW", "AWAITING_OPERATIONS_CLOSURE",
  "COMPLETED", "CLOSED", "CANCELLED", "REJECTED",
] as const;

type T = (key: string, options?: Record<string, unknown>) => string;

/** Request / job-order status → label (namespace `flow`, keys `externalStatus.*`). */
export function externalStatusLabel(tFlow: T, status: string | null | undefined): string {
  if (!status) return "—";
  return tFlow(`externalStatus.${status}`, { defaultValue: status });
}

/** Quotation status (DRAFT, SUBMITTED, REVISED, SELECTED, REJECTED, WITHDRAWN) → label, reusing the existing `quotations` keys. */
export function quoteStatusLabel(tQuotations: T, status: string | null | undefined): string {
  if (!status) return "—";
  return tQuotations(`statusFilter.options.${status}`, { defaultValue: status });
}
