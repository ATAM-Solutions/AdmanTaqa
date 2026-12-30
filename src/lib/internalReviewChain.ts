import type { InternalWorkOrderItem } from "@/types/internalWorkOrder";

/** Chain orders (workflowVersion >= 2, not legacy) use the Maintenance -> Operations -> final-closure review chain. */
export function isChainOrder(order: Pick<InternalWorkOrderItem, "workflow" | "workflowVersion"> | null | undefined): boolean {
  if (!order) return false;
  if (order.workflow) return order.workflow.legacy === false && order.workflow.version >= 2;
  return (order.workflowVersion ?? 1) >= 2;
}

/**
 * Legacy order whose every open task is already COMPLETED (and approved) but the order never reached UNDER_REVIEW:
 * the old "stuck" case. The legacy Approve/Reject review is valid for it.
 */
export function isStuckLegacyInProgress(order: Pick<InternalWorkOrderItem, "status" | "tasks" | "workflow" | "workflowVersion">): boolean {
  if (isChainOrder(order) || order.status !== "IN_PROGRESS") return false;
  const open = (order.tasks ?? []).filter((t) => t.status !== "CLOSED");
  return (order.tasks ?? []).length > 0 && open.every((t) => t.status === "COMPLETED");
}

/**
 * What the SERVER says this viewer may do on the Operations step of this order (`viewerActions.operations` of the order detail).
 * It folds in the permission key, the technician restriction, the role guard and the reviewer rule, exactly like the routes.
 */
export function viewerOperations(
  order: Pick<InternalWorkOrderItem, "viewerActions">,
  hasOpsKey: boolean
): { confirm: boolean; return: boolean; reason: string | null; authoritative: boolean } {
  const ops = order.viewerActions?.operations;
  // An older server does not send the block: keep the permission-key behaviour (the routes still refuse what is not allowed).
  if (!ops) return { confirm: hasOpsKey, return: hasOpsKey, reason: null, authoritative: false };
  return { confirm: !!ops.confirm?.allowed, return: !!ops.return?.allowed, reason: ops.confirm?.reason ?? ops.return?.reason ?? null, authoritative: true };
}

export interface OrderActionFlags {
  chain: boolean;
  /** Legacy Approve / Reject (UNDER_REVIEW, or the stuck IN_PROGRESS case). */
  legacyReview: boolean;
  stuckLegacy: boolean;
  /** Legacy (V1) "warehouse return" workflow step: MAINTENANCE_CLOSED -> AWAITING_OPS_CONFIRMATION. */
  warehouseReturn: boolean;
  /** Legacy single-step Operations closure (AWAITING_OPS_CONFIRMATION). */
  legacyClose: boolean;
  opsConfirm: boolean;
  opsReturn: boolean;
  finalClose: boolean;
  /** Operations returned a chain order to Maintenance: resend it, or return it to the technician. */
  returnDecision: boolean;
}

export function orderActionFlags(
  order: Pick<InternalWorkOrderItem, "status" | "tasks" | "workflow" | "workflowVersion"> & Partial<Pick<InternalWorkOrderItem, "viewerActions">>,
  can: { review: boolean; opsConfirm: boolean; warehouseReturn?: boolean }
): OrderActionFlags {
  const chain = isChainOrder(order);
  const stuckLegacy = isStuckLegacyInProgress(order);
  const ops = viewerOperations(order as Pick<InternalWorkOrderItem, "viewerActions">, can.opsConfirm);
  return {
    chain,
    stuckLegacy,
    legacyReview: !chain && can.review && (order.status === "UNDER_REVIEW" || stuckLegacy),
    warehouseReturn: !chain && !!can.warehouseReturn && order.status === "MAINTENANCE_CLOSED",
    legacyClose: !chain && ops.confirm && order.status === "AWAITING_OPS_CONFIRMATION",
    opsConfirm: chain && ops.confirm && order.status === "AWAITING_OPS_CONFIRMATION",
    opsReturn: chain && ops.return && order.status === "AWAITING_OPS_CONFIRMATION",
    finalClose: chain && can.review && order.status === "AWAITING_FINAL_CLOSURE",
    returnDecision: chain && can.review && order.status === "UNDER_REVIEW",
  };
}

/**
 * On chain orders the technician has neither a second "submit for review" step (the Maintenance approval hands the order on)
 * nor a "return materials" step (leftover parts are settled from the warehouse request and never move the task back).
 */
export function techActionsForOrder<T extends { id: string }>(actions: T[], workflowVersion: number | null | undefined): T[] {
  return (workflowVersion ?? 1) >= 2 ? actions.filter((a) => a.id !== "submitReview" && a.id !== "returnMaterials") : actions;
}

/** Statuses of an APPROVED task on a chain order: read-only for the technician until a reviewer formally returns it. */
export const CHAIN_APPROVED_TASK_STATUSES = ["COMPLETED", "UNDER_REVIEW", "RETURNING_MATERIALS"] as const;

/** A returned technician report needs a comment on chain orders. */
export function reviewReturnNeedsComment(workflowVersion: number | null | undefined): boolean {
  return (workflowVersion ?? 1) >= 2;
}

/** Status of the order that follows an approved task in a chain order -> translation key suffix, or null. */
export function chainHandoffStatus(orderStatus: string | null | undefined): "AWAITING_OPS_CONFIRMATION" | "AWAITING_FINAL_CLOSURE" | null {
  return orderStatus === "AWAITING_OPS_CONFIRMATION" || orderStatus === "AWAITING_FINAL_CLOSURE" ? orderStatus : null;
}
