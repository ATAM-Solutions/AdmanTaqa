import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import enProvider from "@/i18n/locales/en/provider.json";
import arProvider from "@/i18n/locales/ar/provider.json";

vi.mock("@/i18n/config", async () => {
  const { createInstance } = await import("i18next");
  const i = createInstance();
  await i.init({ lng: "en", resources: { en: {} }, interpolation: { escapeValue: false } });
  return { default: i, isRtl: () => false };
});
vi.mock("@/api/config", () => ({ default: {} }));

import QuotationForm from "./QuotationForm";

async function render(lng: "en" | "ar", props: Partial<React.ComponentProps<typeof QuotationForm>> = {}) {
  const i = createInstance();
  await i.use(initReactI18next).init({
    lng, fallbackLng: "en", ns: ["provider"], defaultNS: "provider",
    resources: { en: { provider: enProvider }, ar: { provider: arProvider } }, interpolation: { escapeValue: false },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}><I18nextProvider i18n={i}><QuotationForm rfqId={157} quoting={{ open: true, canSubmit: true }} {...props} /></I18nextProvider></QueryClientProvider>,
  );
}

describe("QuotationForm (initial render)", () => {
  it("defaults the currency to SAR and marks required fields for assistive technology", async () => {
    const html = await render("en");
    expect(html).toContain('data-testid="quote-form"');
    expect(html).toMatch(/<option value="SAR" selected="">SAR<\/option>/);
    expect(html).toContain("Total amount");
    expect(html).toContain("(required)");            // sr-only text next to the asterisk
    expect(html).toContain('aria-required="true"');
    expect(html).toContain("Fields marked * are required.");
  });
  it("shows labelled duration and warranty with explicit units, and a numeric keypad for money", async () => {
    const html = await render("en");
    expect(html).toContain("Duration"); expect(html).toContain("Warranty period");
    expect(html).toContain("day(s)"); expect(html).toContain("hour(s)"); expect(html).toContain("month(s)");
    expect(html).toContain("Enter 0 for no warranty.");
    expect(html).toContain('inputMode="decimal"');
    expect(html).toContain('dir="ltr"');
  });
  it("money, duration, warranty and percentage fields are real number inputs; labor and materials are optional, the total is required", async () => {
    const html = await render("en");
    for (const id of ["q-amount", "q-laborCost", "q-materialCost", "q-durationValue", "q-warrantyValue", "q-term-0-percent"]) {
      expect(html, id).toMatch(new RegExp(`<input[^>]*id="${id}"[^>]*type="number"|<input[^>]*type="number"[^>]*id="${id}"`));
    }
    expect(html).not.toMatch(/<input[^>]*id="q-(amount|laborCost|materialCost)"[^>]*type="text"/);
    expect(html).toMatch(/id="q-amount"[^>]*aria-required="true"/);
    expect(html).not.toMatch(/id="q-laborCost"[^>]*aria-required="true"/);
    expect(html).not.toMatch(/id="q-materialCost"[^>]*aria-required="true"/);
  });
  it("starts with one 100 % installment due on approval and the exact-100 hint", async () => {
    const html = await render("en");
    expect(html.match(/data-testid="quote-term"/g)?.length).toBe(1);
    expect(html).toContain("Total: 100% (must be 100%)");
    expect(html).toContain("at least one installment must be due on approval or at job start");
  });
  it("renders in Arabic with Arabic labels and error-free initial state (no alert before the user acts)", async () => {
    const html = await render("ar");
    expect(html).toContain("المبلغ الإجمالي"); expect(html).toContain("فترة الضمان"); expect(html).toContain("جدول الدفع");
    expect(html).not.toContain('data-testid="quote-error"');
    expect(html).not.toContain('role="alert"');
  });
  it("is unavailable when the server says quoting is closed or a quotation already exists", async () => {
    expect(await render("en", { quoting: { open: false, canSubmit: false, reason: "QUOTING_CLOSED" } })).toContain("no longer open");
    expect(await render("en", { quoting: { canSubmit: false, reason: "QUOTE_ALREADY_EXISTS" } })).toContain("already submitted");
  });
  it("a saved draft opens the form PREFILLED (pricing, schedule, files) so nothing is hidden after a failed upload", async () => {
    const html = await render("en", {
      quoting: { canSubmit: false, reason: "QUOTE_ALREADY_EXISTS" },
      draft: { id: 9, attachments: [{ id: 1, fileName: "scope.pdf", fileUrl: "/u/scope.pdf" }], pricingDetails: JSON.stringify({ amount: 1200, currency: "SAR", laborCost: 300, durationValue: 3, durationUnit: "DAYS" }), quotePaymentTerms: [{ sequence: 1, percent: "40.00", trigger: "ON_APPROVAL" }, { sequence: 2, percent: "60.00", trigger: "ON_JOB_CLOSED" }] },
    });
    expect(html).toContain('data-testid="quote-form"');
    expect(html).toContain('value="1200"'); expect(html).toContain('value="300"'); expect(html).toContain('value="3"');
    expect(html).toContain('value="40"'); expect(html).toContain('value="60"');
    expect(html).toContain("scope.pdf");
    expect(html).toContain('data-testid="quote-submit-draft"');
    expect(html).toContain('data-testid="quote-save-draft"'); expect(html).toContain("Save draft changes");
    expect(html).toContain('data-testid="file-remove"');   // saved files can be removed while editing
  });
  it("revision mode: prefilled, 'Save & submit revision', cancel, existing files kept, no internal submit wording, usable even when new quotes are blocked", async () => {
    const html = await render("en", {
      quoting: { canSubmit: false, reason: "QUOTE_ALREADY_EXISTS" },
      revise: { id: 21, status: "SUBMITTED", attachments: [{ id: 3, fileName: "offer.pdf", fileUrl: "/u/offer.pdf" }], pricingDetails: { amount: 1500, currency: "KWD", laborCost: 400, materialCost: 900, timeline: "3 days", warranty: "6 months", scopeOfWork: "Replace pump", notes: "n1" }, quotePaymentTerms: [{ sequence: 2, percent: 60, trigger: "ON_JOB_CLOSED" }, { sequence: 1, percent: 40, trigger: "ON_APPROVAL" }] },
    });
    expect(html).toContain("Edit quotation #21");
    expect(html).toContain("Save &amp; submit revision");
    expect(html).toContain('data-testid="quote-revise-cancel"');
    expect(html).toContain('value="1500"'); expect(html).toContain("Replace pump");
    expect(html).toContain('value="3"');   // duration parsed from the legacy "3 days"
    expect(html).toContain('value="6"');   // warranty parsed from "6 months"
    expect(html.indexOf('value="40"')).toBeLessThan(html.indexOf('value="60"')); // schedule ordered by sequence
    expect(html).toContain("offer.pdf"); expect(html).toContain("Existing attachments are kept");
    expect(html).not.toContain('data-testid="quote-save-draft"');   // a submitted quotation has no draft to save
    expect(html).toContain('data-testid="file-remove"');
    expect(html).not.toMatch(/submit:\s*(true|false)/i);
  });
  it("a saved draft in Arabic offers the same actions", async () => {
    const html = await render("ar", { draft: { id: 9, attachments: [{ id: 1, fileName: "a.pdf", fileUrl: "/u/a.pdf" }], pricingDetails: { amount: 5, currency: "SAR" }, quotePaymentTerms: [] } });
    expect(html).toContain("حفظ تعديلات المسودة"); expect(html).toContain("إزالة");
  });
  it("revision mode in Arabic", async () => {
    const html = await render("ar", { revise: { id: 21, status: "REVISED", pricingDetails: { amount: 10, currency: "SAR" }, quotePaymentTerms: [] } });
    expect(html).toContain("تعديل العرض رقم 21"); expect(html).toContain("حفظ وإرسال التعديل");
  });
  it("duration is marked required; a new quotation offers 'save as draft'", async () => {
    const html = await render("en");
    expect(html).toContain('data-testid="quote-save-draft"');
    expect(html).toContain("Required to submit.");
  });
});
