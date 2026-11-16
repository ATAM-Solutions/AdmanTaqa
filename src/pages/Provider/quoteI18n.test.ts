import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en/provider.json";
import ar from "@/i18n/locales/ar/provider.json";

const keys = (o: unknown, prefix = ""): string[] =>
  o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k)) : [prefix];

describe("quotation form translations", () => {
  it("English and Arabic have exactly the same quoteForm keys", () => {
    const e = keys((en as { quoteForm: unknown }).quoteForm).sort();
    const a = keys((ar as { quoteForm: unknown }).quoteForm).sort();
    expect(a).toEqual(e);
  });
  it("station stale-selection messages exist in both languages", async () => {
    const en = (await import("@/i18n/locales/en/station.json")).default as { requestDetail: { toasts: Record<string, string> } };
    const ar = (await import("@/i18n/locales/ar/station.json")).default as { requestDetail: { toasts: Record<string, string> } };
    for (const l of [en, ar]) { expect(l.requestDetail.toasts.quoteChanged).toBeTruthy(); expect(l.requestDetail.toasts.quoteChangedTitle).toBeTruthy(); }
    expect(ar.requestDetail.toasts.quoteChanged).toMatch(/[؀-ۿ]/);
  });
  it("every revision screen reason has a message in both languages", () => {
    for (const lang of [en, ar] as { quoteForm: { revise: { denied: Record<string, string> } } }[]) {
      for (const k of ["SELECTED", "REJECTED", "WITHDRAWN", "DRAFT", "NO_PERMISSION", "OTHER"]) expect(lang.quoteForm.revise.denied[k], k).toBeTruthy();
    }
    expect((ar as { quoteForm: { revise: { submit: string } } }).quoteForm.revise.submit).toMatch(/[؀-ۿ]/);
  });
  it("every validation and server code the form can show has a message in both languages", () => {
    const needed = ["AMOUNT_REQUIRED", "AMOUNT_INVALID", "AMOUNT_ZERO", "MONEY_INVALID", "CURRENCY_REQUIRED", "TOTAL_BELOW_COMPONENTS", "DURATION_REQUIRED", "DURATION_INVALID", "DURATION_UNIT_INVALID",
      "WARRANTY_INVALID", "WARRANTY_UNIT_INVALID", "TEXT_TOO_LONG", "PAYMENT_TERMS_COUNT_INVALID", "PAYMENT_TERMS_PERCENT_INVALID", "PAYMENT_TERMS_SEQUENCE_INVALID",
      "PAYMENT_TERMS_TRIGGER_INVALID", "PAYMENT_TERMS_SUM_INVALID", "PAYMENT_TERMS_ORDER_INVALID", "PAYMENT_TERMS_NO_START_INSTALLMENT", "VALIDATION_FAILED",
      "QUOTE_ATTACHMENT_TYPE", "QUOTE_ATTACHMENT_TOO_LARGE", "QUOTE_ATTACHMENT_EMPTY", "QUOTE_ATTACHMENT_DUPLICATE", "QUOTE_ATTACHMENT_LIMIT"];
    for (const lang of [en, ar] as { quoteForm: { validation: Record<string, string> } }[]) for (const k of needed) expect(lang.quoteForm.validation[k], k).toBeTruthy();
    expect((ar as { quoteForm: { validation: Record<string, string> } }).quoteForm.validation.TOTAL_BELOW_COMPONENTS).toMatch(/[؀-ۿ]/);
  });
});
