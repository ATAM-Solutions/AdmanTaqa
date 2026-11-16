import type { MilestoneWorkflow } from "@/api/services/paymentMilestoneService";

/**
 * Which payment actions THIS viewer is offered. Mirrors the backend route guards (`PAYMENT_ROUTE_PERMISSIONS` in the API):
 * the server's per-viewer `workflow.*.allowed` is authoritative when the response says `viewerAware`. An older API answers
 * state-only (`allowed` ignores who is asking): then the decision is NARROWED by the viewer's own permissions — a response can
 * never widen what the user's permissions allow, and a custom payment role keeps working because it holds the same keys.
 */
export const PAYMENT_KEYS = {
  report: ["station.job_orders.confirm_sent", "payments.station_confirm"],
  uploadReceipt: ["station.job_orders.confirm_sent", "payments.confirm_sent", "payments.station_confirm"],
  confirmReceived: ["provider.payments.confirm_received", "payments.confirm_received"],
  request: ["provider_job_v2.review_report"],
} as const;

type Has = (permission: string) => boolean;
const any = (has: Has, keys: readonly string[]) => keys.some((k) => has(k));

export type NextKey =
  | "you.report" | "you.confirm" | "you.request"
  | "waiting.stationPayment" | "waiting.providerPayment" | "waiting.station" | "waiting.provider" | "waiting.request" | "waiting.providerRequest"
  | null;

export interface MilestoneActions {
  canReport: boolean;
  canUploadReceipt: boolean;
  canConfirm: boolean;
  canRequest: boolean;
  /** i18n key under `next.*` naming whoever must act now (null: nothing to say) */
  next: NextKey;
  /** the reason code to explain why the viewer has no action (null when they have one or nothing applies) */
  why: string | null;
}

export function milestoneActions(w: MilestoneWorkflow | null | undefined, side: "station" | "provider", has: Has): MilestoneActions {
  if (!w) return { canReport: false, canUploadReceipt: false, canConfirm: false, canRequest: false, next: null, why: null };
  const aware = w.viewerAware === true;
  const canReport = side === "station" && w.report.allowed && (aware || any(has, PAYMENT_KEYS.report));
  const canUploadReceipt = canReport && (aware ? w.report.canUploadReceipt !== false : any(has, PAYMENT_KEYS.uploadReceipt));
  const canConfirm = side === "provider" && w.confirmReceipt.allowed && (aware || any(has, PAYMENT_KEYS.confirmReceived));
  const canRequest = side === "provider" && Boolean(w.request?.allowed) && (aware || any(has, PAYMENT_KEYS.request));

  const stage = w.stage;
  let next: NextKey = null;
  if (stage === "AWAITING_PROVIDER_REQUEST") next = side === "provider" ? (canRequest ? "you.request" : "waiting.request") : "waiting.providerRequest";
  else if (stage === "AWAITING_REPORT") next = side === "station" ? (canReport ? "you.report" : (w.report.allowed || w.nextActor === "STATION_PAYMENT_AUTHORISED") ? "waiting.stationPayment" : null) : "waiting.station";
  else if (stage === "AWAITING_RECEIPT_CONFIRMATION") next = side === "provider" ? (canConfirm ? "you.confirm" : "waiting.providerPayment") : "waiting.provider";

  const acting = side === "station" ? canReport : stage === "AWAITING_PROVIDER_REQUEST" ? canRequest : canConfirm;
  const why = stage === "SETTLED" || acting ? null
    : side === "station" ? w.report.reason
    : stage === "AWAITING_PROVIDER_REQUEST" ? (w.request?.reason ?? w.confirmReceipt.reason)
    : w.confirmReceipt.reason;
  // an older API said "allowed" for everyone: the local permission check turned it off, so say why
  const whyFinal = why ?? (!acting && stage !== "SETTLED" && ((side === "station" && w.report.allowed) || (side === "provider" && (w.confirmReceipt.allowed || w.request?.allowed))) ? "INSUFFICIENT_PERMISSIONS" : null);
  return { canReport, canUploadReceipt, canConfirm, canRequest, next, why: whyFinal };
}
