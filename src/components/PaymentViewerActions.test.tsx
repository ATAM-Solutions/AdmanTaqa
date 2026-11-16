import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import enPayments from "@/i18n/locales/en/payments.json";
import arPayments from "@/i18n/locales/ar/payments.json";
import { milestoneActions } from "@/lib/paymentMilestoneActions";

vi.mock("@/i18n/config", async () => {
  const { createInstance } = await import("i18next");
  const i = createInstance();
  await i.init({ lng: "en", resources: { en: {} }, interpolation: { escapeValue: false } });
  return { default: i, isRtl: () => false };
});
vi.mock("@/api/config", () => ({ default: {} }));
let perms: string[] = [];
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: (p: string) => perms.includes(p), permissions: perms }) }));

import PaymentMilestonesCard from "./PaymentMilestonesCard";

type W = Parameters<typeof milestoneActions>[0];
const wf = (o: Partial<NonNullable<W>> & { report?: Record<string, unknown>; confirmReceipt?: Record<string, unknown> } = {}): NonNullable<W> => ({
  stage: "AWAITING_REPORT", due: true,
  report: { actor: "STATION", allowed: true, reason: null },
  confirmReceipt: { actor: "PROVIDER", allowed: false, reason: "PAYMENT_NOT_SENT_YET" },
  ...o,
} as NonNullable<W>);
const has = (list: string[]) => (p: string) => list.includes(p);

describe("milestoneActions — what THIS viewer is offered", () => {
  it("older API (no viewerAware): the state says allowed, the viewer's own permissions narrow it", () => {
    const none = milestoneActions(wf(), "station", has([]));
    expect(none.canReport).toBe(false); expect(none.next).toBe("waiting.stationPayment"); expect(none.why).toBe("INSUFFICIENT_PERMISSIONS");
    for (const key of ["station.job_orders.confirm_sent", "payments.station_confirm"]) {
      const a = milestoneActions(wf(), "station", has([key]));
      expect(a.canReport, key).toBe(true); expect(a.next).toBe("you.report"); expect(a.why).toBeNull();
    }
    // payments.confirm_sent opens the RECEIPT upload route only, not the report route
    expect(milestoneActions(wf(), "station", has(["payments.confirm_sent"])).canReport).toBe(false);
  });
  it("viewer-aware API: the server decision is authoritative in both directions (custom roles and overrides included)", () => {
    const denied = milestoneActions(wf({ viewerAware: true, nextActor: "STATION_PAYMENT_AUTHORISED", report: { actor: "STATION", allowed: false, reason: "INSUFFICIENT_PERMISSIONS" } }), "station", has(["station.job_orders.confirm_sent"]));
    expect(denied.canReport).toBe(false); expect(denied.next).toBe("waiting.stationPayment"); expect(denied.why).toBe("INSUFFICIENT_PERMISSIONS");
    const granted = milestoneActions(wf({ viewerAware: true, report: { actor: "STATION", allowed: true, reason: null, canUploadReceipt: true } }), "station", has([]));
    expect(granted.canReport).toBe(true); expect(granted.canUploadReceipt).toBe(true);
    const noUpload = milestoneActions(wf({ viewerAware: true, report: { actor: "STATION", allowed: true, reason: null, canUploadReceipt: false } }), "station", has([]));
    expect(noUpload.canReport).toBe(true); expect(noUpload.canUploadReceipt).toBe(false);
  });
  it("provider: confirm needs confirm_received (older API) or the server's yes; a Provider Manager is told who confirms", () => {
    const sent = wf({ stage: "AWAITING_RECEIPT_CONFIRMATION", report: { actor: "STATION", allowed: false, reason: "MILESTONE_ALREADY_SENT" }, confirmReceipt: { actor: "PROVIDER", allowed: true, reason: null } });
    expect(milestoneActions(sent, "provider", has(["provider.payments.confirm_received"])).canConfirm).toBe(true);
    expect(milestoneActions(sent, "provider", has(["payments.confirm_received"])).next).toBe("you.confirm");
    const mgr = milestoneActions(sent, "provider", has(["provider_job_v2.review_report"]));
    expect(mgr.canConfirm).toBe(false); expect(mgr.next).toBe("waiting.providerPayment"); expect(mgr.why).toBe("INSUFFICIENT_PERMISSIONS");
  });
  it("never widens: a server 'not allowed' stays not allowed whatever the permissions", () => {
    const a = milestoneActions(wf({ report: { actor: "STATION", allowed: false, reason: "MILESTONE_ALREADY_SENT" } }), "station", has(["station.job_orders.confirm_sent", "payments.station_confirm"]));
    expect(a.canReport).toBe(false); expect(a.why).toBe("MILESTONE_ALREADY_SENT");
  });
  it("the other party's side never gets the action", () => {
    expect(milestoneActions(wf(), "provider", has(["station.job_orders.confirm_sent"])).canReport).toBe(false);
  });
});

async function card(lng: "en" | "ar", side: "station" | "provider", workflow: W, p: string[]) {
  perms = p;
  const i = createInstance();
  await i.use(initReactI18next).init({ lng, fallbackLng: "en", ns: ["payments"], defaultNS: "payments", resources: { en: { payments: enPayments }, ar: { payments: arPayments } }, interpolation: { escapeValue: false } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["payment-milestones", side, "98"], [{ id: 51, sequence: 1, percent: "40", trigger: "ON_APPROVAL", amount: "8000.000", currency: "SAR", status: "REQUESTED", receiptUrl: null, referenceNumber: null, workflow }]);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><I18nextProvider i18n={i}><PaymentMilestonesCard side={side} jobOrderId={98} /></I18nextProvider></QueryClientProvider>);
}

describe("PaymentMilestonesCard — WO #98 first installment (SAR 8,000)", () => {
  it("Maintenance Manager (viewer-aware API): no form, no 'your step', the next responsible role is named, in English and Arabic", async () => {
    const w = wf({ viewerAware: true, nextActor: "STATION_PAYMENT_AUTHORISED", report: { actor: "STATION", allowed: false, reason: "INSUFFICIENT_PERMISSIONS" } });
    const en = await card("en", "station", w, ["station.requests.select_quote", "station.job_orders.read"]);
    expect(en).not.toContain('data-testid="report-form"'); expect(en).not.toContain('data-testid="report-sent"'); expect(en).not.toContain("Your step");
    expect(en).toContain("Waiting for the Station Owner or a payments-authorised user"); expect(en).toContain("Your role cannot take this step.");
    const ar = await card("ar", "station", w, []);
    expect(ar).not.toContain('data-testid="report-sent"'); expect(ar).toContain("بانتظار مالك المحطة أو مستخدم مخوّل بالمدفوعات"); expect(ar).toContain("دورك لا يتيح لك هذه الخطوة");
  });
  it("Station Owner: the form with reference and receipt", async () => {
    const w = wf({ viewerAware: true, nextActor: "STATION_PAYMENT_AUTHORISED", report: { actor: "STATION", allowed: true, reason: null, canUploadReceipt: true } });
    const html = await card("en", "station", w, ["station.job_orders.confirm_sent"]);
    expect(html).toContain('data-testid="report-form"'); expect(html).toContain('data-testid="receipt-input"'); expect(html).toContain("Report payment sent");
  });
  it("custom payment role keeps access; an older API response is narrowed by its permissions only", async () => {
    expect(await card("en", "station", wf(), ["payments.station_confirm"])).toContain('data-testid="report-sent"');
    expect(await card("en", "station", wf(), ["station.job_orders.read"])).not.toContain('data-testid="report-sent"');
  });
  it("receipt input follows the upload permission", async () => {
    const w = wf({ viewerAware: true, report: { actor: "STATION", allowed: true, reason: null, canUploadReceipt: false } });
    const html = await card("en", "station", w, []);
    expect(html).toContain('data-testid="report-form"'); expect(html).not.toContain('data-testid="receipt-input"');
  });
  it("provider: Provider Manager sees who confirms, Provider Owner/Accountant see the confirm button", async () => {
    const base = { stage: "AWAITING_RECEIPT_CONFIRMATION", report: { actor: "STATION", allowed: false, reason: "MILESTONE_ALREADY_SENT" } } as const;
    const mgr = await card("en", "provider", wf({ ...base, viewerAware: true, confirmReceipt: { actor: "PROVIDER", allowed: false, reason: "INSUFFICIENT_PERMISSIONS" } }), ["provider_job_v2.review_report"]);
    expect(mgr).not.toContain('data-testid="confirm-received"'); expect(mgr).toContain("Waiting for the Provider Owner or an authorised accountant");
    const owner = await card("en", "provider", wf({ ...base, viewerAware: true, confirmReceipt: { actor: "PROVIDER", allowed: true, reason: null } }), ["provider.payments.confirm_received"]);
    expect(owner).toContain('data-testid="confirm-received"');
    expect(await card("ar", "provider", wf({ ...base, viewerAware: true, confirmReceipt: { actor: "PROVIDER", allowed: false, reason: "INSUFFICIENT_PERMISSIONS" } }), [])).toContain("بانتظار مالك المزوّد أو محاسب مخوّل");
  });
});

import { nextJobAction } from "@/lib/externalFlow";
describe("next-action banner follows the viewer (WO #98)", () => {
  const ms = (workflow: NonNullable<W>) => [{ id: 51, sequence: 1, percent: "40", trigger: "ON_APPROVAL", amount: "8000.000", currency: "SAR", status: "REQUESTED", receiptUrl: null, referenceNumber: null, workflow }] as never;
  it("station: the Maintenance Manager is told who must report; the Station Owner is told to report", () => {
    const aware = (allowed: boolean) => wf({ viewerAware: true, nextActor: "STATION_PAYMENT_AUTHORISED", report: { actor: "STATION", allowed, reason: allowed ? null : "INSUFFICIENT_PERMISSIONS" } });
    expect(nextJobAction({ side: "station", status: "AWAITING_PAYMENT", milestones: ms(aware(false)), hasPermission: has([]) })).toEqual({ key: "station.waitPaymentAuthorised", actor: "other" });
    expect(nextJobAction({ side: "station", status: "AWAITING_PAYMENT", milestones: ms(aware(true)), hasPermission: has(["station.job_orders.confirm_sent"]) })).toEqual({ key: "station.reportPayment", actor: "you" });
    // older API: state-only `allowed`, narrowed by the viewer's own permissions
    expect(nextJobAction({ side: "station", status: "AWAITING_PAYMENT", milestones: ms(wf()), hasPermission: has(["station.requests.select_quote"]) }).key).toBe("station.waitPaymentAuthorised");
    expect(nextJobAction({ side: "station", status: "AWAITING_PAYMENT", milestones: ms(wf()), hasPermission: has(["payments.station_confirm"]) }).key).toBe("station.reportPayment");
  });
  it("provider: only a confirm-authorised viewer is told to confirm", () => {
    const sent = (allowed: boolean) => wf({ viewerAware: true, stage: "AWAITING_RECEIPT_CONFIRMATION", report: { actor: "STATION", allowed: false, reason: "MILESTONE_ALREADY_SENT" }, confirmReceipt: { actor: "PROVIDER", allowed, reason: allowed ? null : "INSUFFICIENT_PERMISSIONS" } });
    expect(nextJobAction({ side: "provider", status: "AWAITING_PAYMENT", milestones: ms(sent(true)), hasPermission: has(["provider.payments.confirm_received"]) })).toEqual({ key: "provider.confirmPayment", actor: "you" });
    expect(nextJobAction({ side: "provider", status: "AWAITING_PAYMENT", milestones: ms(sent(false)), hasPermission: has([]) })).toEqual({ key: "provider.waitPaymentAuthorised", actor: "other" });
  });
});
