import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import enFlow from "@/i18n/locales/en/flow.json";
import arFlow from "@/i18n/locales/ar/flow.json";
import enQuotations from "@/i18n/locales/en/quotations.json";
import arQuotations from "@/i18n/locales/ar/quotations.json";
import enPayments from "@/i18n/locales/en/payments.json";
import arPayments from "@/i18n/locales/ar/payments.json";
import enStation from "@/i18n/locales/en/station.json";
import arStation from "@/i18n/locales/ar/station.json";
import enCommon from "@/i18n/locales/en/common.json";
import arCommon from "@/i18n/locales/ar/common.json";
import enPaymentRecord from "@/i18n/locales/en/paymentRecord.json";
import arPaymentRecord from "@/i18n/locales/ar/paymentRecord.json";
import enActivity from "@/i18n/locales/en/activity.json";
import arActivity from "@/i18n/locales/ar/activity.json";
import enFinal from "@/i18n/locales/en/finalReport.json";
import arFinal from "@/i18n/locales/ar/finalReport.json";
import { EXTERNAL_STATUS_KEYS, externalStatusLabel, quoteStatusLabel } from "./externalStatus";

vi.mock("@/i18n/config", async () => {
  const { createInstance } = await import("i18next");
  const i = createInstance();
  await i.init({ lng: "en", resources: { en: {} }, interpolation: { escapeValue: false } });
  return { default: i, isRtl: () => false };
});
vi.mock("@/api/config", () => ({ default: {} }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: () => true, permissions: [], organization: { id: 1, type: "X" } }) }));

import StationJobOrderDetail from "@/pages/Station/StationJobOrderDetail";
import StationRequestDetail from "@/pages/Station/StationRequestDetail";

const resources = {
  en: { flow: enFlow, quotations: enQuotations, payments: enPayments, station: enStation, common: enCommon, paymentRecord: enPaymentRecord, activity: enActivity, finalReport: enFinal },
  ar: { flow: arFlow, quotations: arQuotations, payments: arPayments, station: arStation, common: arCommon, paymentRecord: arPaymentRecord, activity: arActivity, finalReport: arFinal },
};
const ns = ["flow", "quotations", "payments", "station", "common", "paymentRecord", "activity", "finalReport"];
async function i18n(lng: "en" | "ar") {
  const i = createInstance();
  await i.use(initReactI18next).init({ lng, fallbackLng: "en", ns, defaultNS: "flow", resources, interpolation: { escapeValue: false } });
  return i;
}

describe("external status labels (display only)", () => {
  it("AWAITING_PAYMENT and SELECTED are translated in English and Arabic", async () => {
    const en = (await i18n("en")).getFixedT("en", "flow"); const ar = (await i18n("ar")).getFixedT("ar", "flow");
    expect(externalStatusLabel(en, "AWAITING_PAYMENT")).toBe("Awaiting payment");
    expect(externalStatusLabel(ar, "AWAITING_PAYMENT")).toBe("بانتظار الدفع");
    const qEn = (await i18n("en")).getFixedT("en", "quotations"); const qAr = (await i18n("ar")).getFixedT("ar", "quotations");
    expect(quoteStatusLabel(qEn, "SELECTED")).toBe("Selected"); expect(quoteStatusLabel(qAr, "SELECTED")).toBe("مُختار");
    expect(quoteStatusLabel(qAr, "REVISED")).toBe("مُعدَّل");
  });
  it("every listed status has a non-empty label in both languages; unknown codes fall back to the raw value (the API is never changed)", async () => {
    for (const lng of ["en", "ar"] as const) {
      const f = (await i18n(lng)).getFixedT(lng, "flow");
      for (const k of EXTERNAL_STATUS_KEYS) { const v = externalStatusLabel(f, k); expect(v, `${lng}:${k}`).toBeTruthy(); expect(v).not.toBe(k); }
      expect(externalStatusLabel(f, "SOMETHING_NEW")).toBe("SOMETHING_NEW");
      expect(externalStatusLabel(f, null)).toBe("—");
    }
    expect(externalStatusLabel((await i18n("ar")).getFixedT("ar", "flow"), "AWAITING_PAYMENT")).toMatch(/[؀-ۿ]/);
  });
});

async function render(lng: "en" | "ar", seed: (qc: QueryClient) => void, ui: React.ReactElement, route: string, path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seed(qc);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}><I18nextProvider i18n={await i18n(lng)}><MemoryRouter initialEntries={[route]}><Routes><Route path={path} element={ui} /></Routes></MemoryRouter></I18nextProvider></QueryClientProvider>,
  );
}

describe("pages show the translated status, not the raw code", () => {
  it("station job order: AWAITING_PAYMENT", async () => {
    const seed = (qc: QueryClient) => { qc.setQueryData(["station-job-order", "7"], { id: 7, status: "AWAITING_PAYMENT", paymentRecord: { status: "NOT_STARTED" }, ExternalRequest: { formData: {} } }); qc.setQueryData(["payment-milestones", "station", "7"], []); };
    const en = await render("en", seed, <StationJobOrderDetail />, "/station-job-orders/7", "/station-job-orders/:id");
    expect(en).toContain("Awaiting payment"); expect(en).not.toContain(">AWAITING_PAYMENT<");
    const ar = await render("ar", seed, <StationJobOrderDetail />, "/station-job-orders/7", "/station-job-orders/:id");
    expect(ar).toContain("بانتظار الدفع"); expect(ar).not.toContain(">AWAITING_PAYMENT<");
  });
  it("station request: the request status and the SELECTED quotation badge", async () => {
    const detail = { id: 157, status: "AWAITING_PAYMENT", createdAt: "2026-11-16T03:18:15.000Z", formData: { title: "t", description: "d" }, quotes: [{ id: 116, status: "SELECTED", providerName: "Provider P", amount: 20000, currency: "SAR", paymentTerms: [], attachments: [] }], jobOrders: [], recipients: [] };
    const seed = (qc: QueryClient) => qc.setQueryData(["station-request", "157"], detail);
    const en = await render("en", seed, <StationRequestDetail />, "/station-requests/157", "/station-requests/:id");
    expect(en).toContain("Awaiting payment"); expect(en).toContain("Selected"); expect(en).not.toContain(">AWAITING_PAYMENT<"); expect(en).not.toContain(">SELECTED<");
    const ar = await render("ar", seed, <StationRequestDetail />, "/station-requests/157", "/station-requests/:id");
    expect(ar).toContain("بانتظار الدفع"); expect(ar).toContain("مُختار"); expect(ar).not.toContain(">AWAITING_PAYMENT<"); expect(ar).not.toContain(">SELECTED<");
  });
});
