import { milestoneActions } from "@/lib/paymentMilestoneActions";
import type { Milestone } from "@/api/services/paymentMilestoneService";

/** Read-only roll-up of an installment schedule, used by the summaries on the RFQ / Quotation / Request pages. */
export interface PaymentProgress {
  total: number;
  settled: number;
  awaitingReport: number;
  awaitingConfirmation: number;
  dueLater: number;
  disputed: number;
  /** percentage of the contract value that is settled (sum of settled installments' percent) */
  settledPercent: number;
  /** who has to move next; null when nothing is waiting on anyone right now */
  waitingOn: "STATION" | "PROVIDER" | null;
}

export function summarizePayments(milestones: Milestone[]): PaymentProgress {
  const p: PaymentProgress = { total: milestones.length, settled: 0, awaitingReport: 0, awaitingConfirmation: 0, dueLater: 0, disputed: 0, settledPercent: 0, waitingOn: null };
  for (const m of milestones) {
    const stage = m.workflow?.stage ?? "DUE_LATER";
    if (stage === "SETTLED") { p.settled += 1; p.settledPercent += Number(m.percent) || 0; }
    else if (stage === "AWAITING_REPORT") p.awaitingReport += 1;
    else if (stage === "AWAITING_RECEIPT_CONFIRMATION") p.awaitingConfirmation += 1;
    else if (stage === "DISPUTED") p.disputed += 1;
    else p.dueLater += 1;
  }
  p.settledPercent = Math.round(p.settledPercent * 100) / 100;
  if (p.awaitingReport > 0) p.waitingOn = "STATION";
  else if (p.awaitingConfirmation > 0) p.waitingOn = "PROVIDER";
  return p;
}

export type NextActionKey =
  | "provider.confirmPayment"
  | "provider.waitStationPayment"
  | "provider.waitPaymentAuthorised"
  | "provider.assignOperator"
  | "provider.work"
  | "provider.rework"
  | "provider.waitReview"
  | "provider.startWork"
  | "provider.submitReport"
  | "provider.waitMaintenance"
  | "provider.waitOperations"
  | "provider.managerApprove"
  | "provider.waitProviderManager"
  | "provider.waitFinalClosure"
  | "provider.requestFinalInstallment"
  | "provider.waitRequest"
  | "station.reportPayment"
  | "station.waitProviderConfirm"
  | "station.waitPaymentAuthorised"
  | "station.legacyPayment"
  | "station.review"
  | "station.reviewMaintenance"
  | "station.reviewOperations"
  | "station.waitMaintenance"
  | "station.waitOperations"
  | "station.closeWorkOrder"
  | "station.waitFinalClosure"
  | "station.waitProviderManager"
  | "station.waitProviderRequest"
  | "station.waitProviderWork"
  | "station.paymentRejected"
  | "none.cancelled"
  | "none.done"
  | "none.technicalDone"
  | "none.waiting";

export interface NextAction {
  key: NextActionKey;
  /** "you" = the viewer must act on this page; "other" = someone else must; "none" = nothing to do */
  actor: "you" | "other" | "none";
}

interface JobInput {
  side: "provider" | "station";
  status?: string | null;
  paymentRejected?: boolean;
  /** undefined while the schedule is still loading or the viewer may not read payments */
  milestones?: Milestone[];
  /** the single-payment record is awaiting the station and the job has no schedule */
  legacyAwaitingStation?: boolean;
  operatorCount?: number;
  /** execution facts (provider): false = nothing started yet; hasCompletedVisit = evidence is ready for the final report */
  hasVisit?: boolean;
  hasCompletedVisit?: boolean;
  /** where the two-step review stands (from GET .../review) and which stage the viewer may decide */
  reviewStage?: string;
  canReviewMaintenance?: boolean;
  canReviewOperations?: boolean;
  /** provider: the viewer holds provider_job_v2.review_report (approves the technician's report, requests the final installment) */
  canReviewReport?: boolean;
  /** the viewer's permission check: payment buttons are offered only to a viewer who may take them (see milestoneActions) */
  hasPermission?: (permission: string) => boolean;
  /** every installment confirmed by the provider; undefined while unknown */
  financiallySettled?: boolean;
}

/**
 * The one thing this viewer should do next on a job order. Payment steps come first (they gate activation and
 * closure), then the execution state. Derived only from data the page already loads; the server still enforces
 * every permission.
 */
export function nextJobAction(i: JobInput): NextAction {
  const { side, status } = i;
  if (status === "CANCELLED") return { key: "none.cancelled", actor: "none" };

  if (i.paymentRejected) return { key: side === "station" ? "station.paymentRejected" : "provider.waitStationPayment", actor: side === "station" ? "you" : "other" };

  const ms = i.milestones ?? [];
  const has = i.hasPermission ?? (() => true);
  const acts = ms.map((m) => milestoneActions(m.workflow, side, has));
  if (side === "provider") {
    if (acts.some((a) => a.canConfirm)) return { key: "provider.confirmPayment", actor: "you" };
    if (ms.some((m) => m.workflow?.stage === "AWAITING_RECEIPT_CONFIRMATION")) return { key: "provider.waitPaymentAuthorised", actor: "other" };
    if (ms.some((m) => m.workflow?.stage === "AWAITING_PROVIDER_REQUEST")) {
      return acts.some((a) => a.canRequest)
        ? { key: "provider.requestFinalInstallment", actor: "you" }
        : { key: "provider.waitRequest", actor: "other" };
    }
    if (ms.some((m) => m.workflow?.stage === "AWAITING_REPORT")) return { key: "provider.waitStationPayment", actor: "other" };
  } else {
    if (acts.some((a) => a.canReport)) return { key: "station.reportPayment", actor: "you" };
    if (ms.some((m) => m.workflow?.stage === "AWAITING_REPORT" && (m.workflow.report.allowed || m.workflow.nextActor === "STATION_PAYMENT_AUTHORISED"))) return { key: "station.waitPaymentAuthorised", actor: "other" };
    if (ms.some((m) => m.workflow?.stage === "AWAITING_PROVIDER_REQUEST")) return { key: "station.waitProviderRequest", actor: "other" };
    if (ms.some((m) => m.workflow?.stage === "AWAITING_RECEIPT_CONFIRMATION")) return { key: "station.waitProviderConfirm", actor: "other" };
    if (i.legacyAwaitingStation) return { key: "station.legacyPayment", actor: "you" };
  }

  switch (status) {
    case "UNDER_REVIEW": {
      const stage = i.reviewStage;
      if (side === "provider") {
        if (stage === "AWAITING_PROVIDER_MANAGER") return i.canReviewReport ? { key: "provider.managerApprove", actor: "you" } : { key: "provider.waitProviderManager", actor: "other" };
        if (stage === "AWAITING_FINAL_CLOSURE") return { key: "provider.waitFinalClosure", actor: "other" };
        const key = stage === "AWAITING_OPERATIONS_MANAGER" ? "provider.waitOperations" : stage === "AWAITING_MAINTENANCE_MANAGER" ? "provider.waitMaintenance" : "provider.waitReview";
        return { key, actor: "other" };
      }
      if (stage === "AWAITING_PROVIDER_MANAGER") return { key: "station.waitProviderManager", actor: "other" };
      if (stage === "AWAITING_FINAL_CLOSURE") return i.canReviewMaintenance ? { key: "station.closeWorkOrder", actor: "you" } : { key: "station.waitFinalClosure", actor: "other" };
      if (stage === "AWAITING_MAINTENANCE_MANAGER") return i.canReviewMaintenance ? { key: "station.reviewMaintenance", actor: "you" } : { key: "station.waitMaintenance", actor: "other" };
      if (stage === "AWAITING_OPERATIONS_MANAGER") return i.canReviewOperations ? { key: "station.reviewOperations", actor: "you" } : { key: "station.waitOperations", actor: "other" };
      return { key: "station.review", actor: "you" };
    }
    case "REWORK_REQUIRED":
      return side === "provider" ? { key: "provider.rework", actor: "you" } : { key: "station.waitProviderWork", actor: "other" };
    case "ACTIVE":
    case "IN_PROGRESS":
    case "WAITING_PARTS":
      if (side === "provider") {
        if ((i.operatorCount ?? 1) === 0) return { key: "provider.assignOperator", actor: "you" };
        if (i.hasCompletedVisit) return { key: "provider.submitReport", actor: "you" };
        if (i.hasVisit === false) return { key: "provider.startWork", actor: "you" };
        return { key: "provider.work", actor: "you" };
      }
      return { key: "station.waitProviderWork", actor: "other" };
    case "COMPLETED":
    case "CLOSED":
      // technical approval is not payment: until every installment is confirmed the job is not "done"
      return i.financiallySettled === false ? { key: "none.technicalDone", actor: "none" } : { key: "none.done", actor: "none" };
    default:
      return { key: "none.waiting", actor: "none" };
  }
}
