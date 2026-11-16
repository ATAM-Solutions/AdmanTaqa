/** Server code for a stale quotation selection: the provider revised the quotation after the station loaded it. */
export const QUOTE_VERSION_CHANGED = "QUOTE_VERSION_CHANGED";

/** True when an API error is the stale-version conflict (HTTP 409 with that code). */
export function isQuoteVersionConflict(err: unknown): boolean {
  const r = (err as { response?: { status?: number; data?: { code?: string } } } | null)?.response;
  return r?.status === 409 && r?.data?.code === QUOTE_VERSION_CHANGED;
}

/**
 * The version the station must echo back when it selects `quoteId`: the version it is looking at right now. `undefined` when the
 * API did not provide one (then no guard is sent: the older server behaviour).
 */
export function expectedVersionFor(quotes: { id: number; version?: number | null }[], quoteId: number): number | undefined {
  const v = quotes.find((q) => q.id === quoteId)?.version;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined;
}
