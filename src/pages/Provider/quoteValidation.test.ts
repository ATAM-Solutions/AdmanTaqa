import { describe, expect, it } from "vitest";
import {
  EMPTY_VALUES, buildPaymentTerms, buildPricingJson, fileKey, issuesFromServer, nextTermRow, normalizeNumberInput, termsSum,
  toMinor, validateFile, validateQuote, validateTerms, type QuoteFormValues, type TermRow,
} from "./quoteValidation";

const ok = (over: Partial<QuoteFormValues> = {}): QuoteFormValues => ({ ...EMPTY_VALUES, amount: "1200", laborCost: "300", materialCost: "900", durationValue: "2", ...over });
const T = (percent: string, trigger: string): TermRow => ({ percent, trigger });
const GOOD: TermRow[] = [T("40", "ON_APPROVAL"), T("60", "ON_JOB_CLOSED")];
const codes = (v: QuoteFormValues, terms = GOOD, d = 2) => validateQuote(v, terms, d).map((i) => `${i.field}:${i.code}`);

describe("money", () => {
  it("accepts valid amounts and defaults the currency to SAR", () => {
    expect(EMPTY_VALUES.currency).toBe("SAR");
    expect(codes(ok())).toEqual([]);
    expect(codes(ok({ amount: "1200.50" }))).toEqual([]);
  });
  it("rejects empty, zero, negative, non-finite, exponent, comma and over-precise amounts", () => {
    expect(codes(ok({ amount: "" }))).toContain("amount:AMOUNT_REQUIRED");
    expect(codes(ok({ amount: "0", laborCost: "", materialCost: "" }))).toContain("amount:AMOUNT_ZERO");
    for (const bad of ["-5", "NaN", "Infinity", "1e3", "1,000", "abc", "12.345", " ", "1.2.3", "٣٠٠"]) {
      if (bad.trim() === "") continue;
      expect(codes(ok({ amount: bad, laborCost: "", materialCost: "" })), bad).toContain("amount:AMOUNT_INVALID");
    }
    expect(codes(ok({ amount: "1000000000000", laborCost: "", materialCost: "" }))).toContain("amount:AMOUNT_INVALID");
  });
  it("uses the currency exponent: 3 decimals for KWD, whole numbers for 0", () => {
    expect(codes(ok({ amount: "1.234", currency: "KWD", laborCost: "", materialCost: "" }), GOOD, 3)).toEqual([]);
    expect(codes(ok({ amount: "1.2345", currency: "KWD", laborCost: "", materialCost: "" }), GOOD, 3)).toContain("amount:AMOUNT_INVALID");
    expect(codes(ok({ amount: "10.5", laborCost: "", materialCost: "" }), GOOD, 0)).toContain("amount:AMOUNT_INVALID");
    expect(toMinor("10.500", 2)).toBe(1050n);
  });
  it("labor and material are optional but must be valid, non-negative amounts", () => {
    expect(codes(ok({ laborCost: "", materialCost: "" }))).toEqual([]);
    expect(codes(ok({ laborCost: "-1" }))).toContain("laborCost:MONEY_INVALID");
    expect(codes(ok({ materialCost: "x" }))).toContain("materialCost:MONEY_INVALID");
  });
  it("the total cannot be below labor + material (exact decimals), equality is fine", () => {
    expect(codes(ok({ amount: "100", laborCost: "40", materialCost: "70" }))).toContain("amount:TOTAL_BELOW_COMPONENTS");
    expect(codes(ok({ amount: "110", laborCost: "40", materialCost: "70" }))).toEqual([]);
    expect(codes(ok({ amount: "0.3", laborCost: "0.1", materialCost: "0.2" }))).toEqual([]);
    expect(codes(ok({ amount: "1.001", laborCost: "1.000", materialCost: "0.002", currency: "KWD" }), GOOD, 3)).toContain("amount:TOTAL_BELOW_COMPONENTS");
  });
  it("normalises Arabic-Indic digits and thousands separators typed by the user", () => {
    expect(normalizeNumberInput("١٢٣٫٥٠")).toBe("123.50");
    expect(normalizeNumberInput("1,234 567")).toBe("1234567");
    expect(codes(ok({ amount: normalizeNumberInput("١٢٠٠"), laborCost: "", materialCost: "" }))).toEqual([]);
  });
});

describe("duration and warranty", () => {
  it("are optional; duration must be a positive whole number, warranty may be 0", () => {
    expect(codes(ok({ durationValue: "3", durationUnit: "DAYS", warrantyValue: "0", warrantyUnit: "MONTHS" }))).toEqual([]);
    expect(codes(ok({ durationValue: "12", durationUnit: "HOURS", warrantyValue: "90", warrantyUnit: "DAYS" }))).toEqual([]);
    expect(codes(ok({ durationValue: "0" }))).toContain("duration:DURATION_INVALID");
    expect(codes(ok({ durationValue: "-2" }))).toContain("duration:DURATION_INVALID");
    expect(codes(ok({ durationValue: "1.5" }))).toContain("duration:DURATION_INVALID");
    expect(codes(ok({ durationValue: "abc" }))).toContain("duration:DURATION_INVALID");
    expect(codes(ok({ warrantyValue: "-1" }))).toContain("warranty:WARRANTY_INVALID");
    expect(codes(ok({ durationValue: "100001" }))).toContain("duration:DURATION_INVALID");
  });
  it("rejects units that are not offered (weeks, hours for warranty)", () => {
    expect(codes(ok({ durationValue: "2", durationUnit: "WEEKS" as never }))).toContain("duration:DURATION_UNIT_INVALID");
    expect(codes(ok({ warrantyValue: "2", warrantyUnit: "HOURS" as never }))).toContain("warranty:WARRANTY_UNIT_INVALID");
  });
  it("buildPricingJson sends structured keys AND the legacy free text, only for the fields that were filled", () => {
    const p = buildPricingJson(ok({ durationValue: "3", durationUnit: "DAYS", warrantyValue: "0", warrantyUnit: "MONTHS", notes: " n " }), {
      duration: (n, u) => `${n} ${u}`, warranty: (n) => (n === 0 ? "none" : `${n}`),
    });
    expect(p).toMatchObject({ amount: 1200, currency: "SAR", laborCost: 300, materialCost: 900, durationValue: 3, durationUnit: "DAYS", timeline: "3 DAYS", warrantyValue: 0, warrantyUnit: "MONTHS", warranty: "none", notes: "n" });
    const bare = buildPricingJson(ok({ laborCost: "", materialCost: "", durationValue: "" }), { duration: () => "", warranty: () => "" });
    expect(Object.keys(bare).sort()).toEqual(["amount", "currency"]);
  });
});

describe("payment schedule", () => {
  it("must total exactly 100 (hundredths-exact)", () => {
    expect(validateTerms([T("100", "ON_APPROVAL")])).toEqual([]);
    expect(validateTerms([T("33.34", "ON_APPROVAL"), T("33.33", "ON_JOB_START"), T("33.33", "ON_JOB_CLOSED")])).toEqual([]);
    expect(validateTerms([T("33.33", "ON_APPROVAL"), T("33.33", "ON_JOB_START"), T("33.33", "ON_JOB_CLOSED")]).map((i) => i.code)).toEqual(["PAYMENT_TERMS_SUM_INVALID"]);
    expect(validateTerms([T("50", "ON_APPROVAL"), T("49.99", "ON_JOB_CLOSED")]).map((i) => i.code)).toEqual(["PAYMENT_TERMS_SUM_INVALID"]);
    expect(termsSum([T("0.1", "ON_APPROVAL"), T("0.2", "ON_JOB_START")])).toBe(0.3);
  });
  it("rejects invalid percentages and an unknown trigger", () => {
    for (const bad of ["0", "-1", "101", "abc", "", "10.001"]) expect(validateTerms([T(bad, "ON_APPROVAL")]).map((i) => i.code)).toContain("PAYMENT_TERMS_PERCENT_INVALID");
    expect(validateTerms([T("100", "NEVER")]).map((i) => i.code)).toContain("PAYMENT_TERMS_TRIGGER_INVALID");
  });
  it("requires a start installment (approval or job start): the station approval refuses a plan without one", () => {
    expect(validateTerms([T("100", "ON_JOB_CLOSED")]).map((i) => i.code)).toEqual(["PAYMENT_TERMS_NO_START_INSTALLMENT"]);
    expect(validateTerms([T("50", "ON_COMPLETION_SUBMITTED"), T("50", "ON_JOB_CLOSED")]).map((i) => i.code)).toEqual(["PAYMENT_TERMS_NO_START_INSTALLMENT"]);
    expect(validateTerms([T("100", "ON_JOB_START")])).toEqual([]);
  });
  it("must follow the job timeline; a final closure installment is optional; at most 5 installments", () => {
    expect(validateTerms([T("50", "ON_JOB_CLOSED"), T("50", "ON_APPROVAL")]).map((i) => i.code)).toContain("PAYMENT_TERMS_ORDER_INVALID");
    expect(validateTerms([T("30", "ON_APPROVAL"), T("30", "ON_JOB_START"), T("40", "ON_COMPLETION_SUBMITTED")])).toEqual([]);
    expect(validateTerms(Array.from({ length: 6 }, () => T("16.66", "ON_APPROVAL"))).map((i) => i.code)).toContain("PAYMENT_TERMS_COUNT_INVALID");
    expect(validateTerms([]).map((i) => i.code)).toContain("PAYMENT_TERMS_COUNT_INVALID");
  });
  it("buildPaymentTerms numbers the installments by list order; nextTermRow proposes the remainder and a later trigger", () => {
    expect(buildPaymentTerms(GOOD)).toEqual([{ sequence: 1, percent: 40, trigger: "ON_APPROVAL" }, { sequence: 2, percent: 60, trigger: "ON_JOB_CLOSED" }]);
    expect(nextTermRow([T("40", "ON_APPROVAL")])).toEqual({ percent: "60", trigger: "ON_JOB_START" });
    expect(nextTermRow([T("100", "ON_JOB_CLOSED")]).trigger).toBe("ON_JOB_CLOSED");
  });
});

describe("attachments", () => {
  const f = (name: string, size = 100, type = "application/pdf") => ({ name, size, type });
  it("accepts PDF and images, refuses other types, empty and oversized files", () => {
    expect(validateFile(f("a.pdf"), [], 0)).toBeNull();
    expect(validateFile(f("a.png", 5, "image/png"), [], 0)).toBeNull();
    expect(validateFile(f("a.txt", 5, "text/plain"), [], 0)?.code).toBe("QUOTE_ATTACHMENT_TYPE");
    expect(validateFile(f("a.pdf", 15 * 1024 * 1024 + 1), [], 0)?.code).toBe("QUOTE_ATTACHMENT_TOO_LARGE");
    expect(validateFile(f("a.pdf", 15 * 1024 * 1024), [], 0)).toBeNull();
    expect(validateFile(f("a.pdf", 0), [], 0)?.code).toBe("QUOTE_ATTACHMENT_EMPTY");
  });
  it("refuses duplicates (same name and size, or same name as a file already saved on the draft) and more than 10", () => {
    expect(validateFile(f("a.pdf", 100), [{ name: "a.pdf", size: 100 }], 1)?.code).toBe("QUOTE_ATTACHMENT_DUPLICATE");
    expect(validateFile(f("a.pdf", 100), [{ name: "a.pdf", size: -1 }], 1)?.code).toBe("QUOTE_ATTACHMENT_DUPLICATE");
    expect(validateFile(f("a.pdf", 101), [{ name: "a.pdf", size: 100 }], 1)).toBeNull();
    expect(validateFile(f("z.pdf"), [], 10)?.code).toBe("QUOTE_ATTACHMENT_LIMIT");
    expect(fileKey(f("a.pdf"))).toBe("a.pdf|100|application/pdf");
  });
});

describe("server errors", () => {
  it("maps domain field codes, structured duration/warranty fields and payment-term codes to form fields", () => {
    expect(issuesFromServer({ code: "QUOTE_PRICING_INVALID", fields: [{ field: "amount", code: "TOTAL_BELOW_COMPONENTS" }, { field: "durationUnit", code: "DURATION_UNIT_INVALID" }, { field: "warrantyValue", code: "WARRANTY_INVALID" }] }))
      .toEqual([{ field: "amount", code: "TOTAL_BELOW_COMPONENTS" }, { field: "duration", code: "DURATION_UNIT_INVALID" }, { field: "warranty", code: "WARRANTY_INVALID" }]);
    expect(issuesFromServer({ code: "PAYMENT_TERMS_NO_START_INSTALLMENT", fields: [{ field: "paymentTerms", code: "PAYMENT_TERMS_NO_START_INSTALLMENT" }] })).toEqual([{ field: "terms", code: "PAYMENT_TERMS_NO_START_INSTALLMENT" }]);
    expect(issuesFromServer({ code: "PAYMENT_TERMS_SUM_INVALID", fields: [] })).toEqual([{ field: "terms", code: "PAYMENT_TERMS_SUM_INVALID" }]);
  });
  it("maps the schema validator's envelope to a translated generic message on the right area", () => {
    expect(issuesFromServer({ code: "VALIDATION_FAILED", fields: [{ field: "body.paymentTerms.0.percent", code: "VALIDATION_FAILED" }] })).toEqual([{ field: "terms", code: "VALIDATION_FAILED" }]);
    expect(issuesFromServer({ code: "X", fields: [] })).toEqual([]);
  });
});

import { termsFromSaved, valuesFromPricing } from "./quoteValidation";
describe("duration required at final submission, optional for drafts", () => {
  const ok = { ...EMPTY_VALUES, amount: "100" };
  const terms = [{ percent: "100", trigger: "ON_APPROVAL" }];
  it("final submission needs a duration", () => {
    expect(validateQuote(ok, terms, 2).map((i) => i.code)).toEqual(["DURATION_REQUIRED"]);
    expect(validateQuote({ ...ok, durationValue: "2" }, terms, 2)).toEqual([]);
  });
  it("a draft may omit it, but a bad duration is still rejected", () => {
    expect(validateQuote(ok, terms, 2, { final: false })).toEqual([]);
    expect(validateQuote({ ...ok, durationValue: "0" }, terms, 2, { final: false }).map((i) => i.code)).toEqual(["DURATION_INVALID"]);
  });
  it("warranty stays optional and 0 is valid (no warranty)", () => {
    expect(validateQuote({ ...ok, durationValue: "1", warrantyValue: "0" }, terms, 2)).toEqual([]);
  });
});
describe("prefill from a stored quotation", () => {
  it("structured keys win; legacy text is read only when unambiguous", () => {
    const a = valuesFromPricing({ amount: 10, currency: "KWD", durationValue: 5, durationUnit: "HOURS", warrantyValue: 0, warrantyUnit: "DAYS", timeline: "9 days" });
    expect([a.durationValue, a.durationUnit, a.warrantyValue, a.warrantyUnit, a.currency]).toEqual(["5", "HOURS", "0", "DAYS", "KWD"]);
    const b = valuesFromPricing({ amount: 10, currency: "SAR", timeline: "3 days", warranty: "6 months" });
    expect([b.durationValue, b.durationUnit, b.warrantyValue, b.warrantyUnit]).toEqual(["3", "DAYS", "6", "MONTHS"]);
    const c = valuesFromPricing({ amount: 10, currency: "SAR", timeline: "a few weeks", warranty: "yes" });
    expect([c.durationValue, c.warrantyValue]).toEqual(["", ""]);
    expect(valuesFromPricing(null).currency).toBe("SAR");
  });
  it("terms are ordered by sequence, percent normalised; empty falls back to one 100 % row", () => {
    expect(termsFromSaved([{ sequence: 2, percent: "60.00", trigger: "ON_JOB_CLOSED" }, { sequence: 1, percent: "40.00", trigger: "ON_APPROVAL" }])).toEqual([{ percent: "40", trigger: "ON_APPROVAL" }, { percent: "60", trigger: "ON_JOB_CLOSED" }]);
    expect(termsFromSaved([])).toEqual([{ percent: "100", trigger: "ON_APPROVAL" }]);
  });
});
