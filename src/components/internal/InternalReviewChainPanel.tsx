import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle, Loader2, Lock, PackageCheck, RotateCcw, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/patterns/ConfirmDialog";
import { useAuth } from "@/context/AuthContext";
import { InternalOrderActionError } from "@/api/services/internalWorkOrderService";
import useOpsConfirmInternalWorkOrder from "@/hooks/Station/useOpsConfirmInternalWorkOrder";
import useOpsReturnInternalWorkOrder from "@/hooks/Station/useOpsReturnInternalWorkOrder";
import useDecideReturnedInternalWorkOrder from "@/hooks/Station/useDecideReturnedInternalWorkOrder";
import useFinalCloseInternalWorkOrder from "@/hooks/Station/useFinalCloseInternalWorkOrder";
import useReviewInternalWorkOrder from "@/hooks/Station/useReviewInternalWorkOrder";
import useCloseInternalWorkOrder from "@/hooks/Station/useCloseInternalWorkOrder";
import useWarehouseReturnInternalWorkOrder from "@/hooks/Station/useWarehouseReturnInternalWorkOrder";
import { isExecutorOnly } from "@/lib/accessControl";
import { viewerOperations, orderActionFlags } from "@/lib/internalReviewChain";
import type {
  InternalWorkOrderItem,
  PartsReconciliationLine,
  ReviewChainActor,
  ReviewHistoryEntry,
} from "@/types/internalWorkOrder";

const ERROR_CODES = [
  "OPERATIONS_ROLE_REQUIRED",
  "SEPARATION_OF_DUTIES",
  "COMMENT_REQUIRED",
  "TASKS_NOT_APPROVED",
  "PARTS_UNRESOLVED",
  "WORK_ORDER_NOT_AWAITING_OPS_CONFIRMATION",
  "WORK_ORDER_NOT_AWAITING_FINAL_CLOSURE",
  "WORK_ORDER_LEGACY_WORKFLOW",
  "WORK_ORDER_NOT_MAINTENANCE_CLOSED",
  "WORK_ORDER_REVIEW_CHAIN",
  "INSUFFICIENT_PERMISSIONS",
] as const;

const STAGE_KEYS = [
  "NOT_STARTED", "IN_EXECUTION", "AWAITING_MAINTENANCE_REVIEW", "AWAITING_OPERATIONS_REVIEW",
  "AWAITING_FINAL_CLOSURE", "AWAITING_WAREHOUSE_RETURN", "CLOSED",
];

/** Lines that still block closure, with a readable reason per blocker. */
function BlockingLines({ lines }: { lines: PartsReconciliationLine[] }) {
  const { t } = useTranslation("station");
  return (
    <ul className="space-y-1 text-sm" data-testid="blocking-lines">
      {lines.map((l, i) => (
        <li key={`${l.warehouseOrderId}-${l.itemId}-${i}`} className="flex flex-wrap items-center gap-2" data-testid="blocking-line">
          <span className="font-medium" dir="auto">{l.partName}</span>
          {l.blockers.map((b) => (
            <Badge key={b} variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
              {t(`internalWorkOrders.chain.parts.blockers.${b}`, { defaultValue: b })}
            </Badge>
          ))}
        </li>
      ))}
    </ul>
  );
}

function PartsTable({ order }: { order: InternalWorkOrderItem }) {
  const { t } = useTranslation("station");
  const pr = order.partsReconciliation;
  const p = "internalWorkOrders.chain.parts";
  return (
    <Card data-testid="parts-reconciliation">
      <CardHeader><CardTitle className="text-base">{t(`${p}.title`)}</CardTitle></CardHeader>
      <CardContent>
        {!pr || !pr.hasIssuedParts ? (
          <p className="text-sm text-muted-foreground" data-testid="parts-none">{t(`${p}.none`)}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm" data-testid="parts-table">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  {["part", "issued", "received", "used", "returned", "awaitingWarehouse", "unresolved", "status"].map((c) => (
                    <th key={c} className="py-1 pe-3 text-start font-medium">{t(`${p}.${c}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pr.lines.map((l, i) => (
                  <tr key={`${l.warehouseOrderId}-${l.itemId}-${i}`} className="border-t align-top" data-testid="parts-row">
                    <td className="py-2 pe-3" dir="auto">
                      {l.partName}
                      {l.warehouseOrderId != null ? <span className="block text-xs text-muted-foreground">{t(`${p}.order`, { id: l.warehouseOrderId })}</span> : null}
                    </td>
                    <td className="pe-3">{l.issued}</td>
                    <td className="pe-3">{l.received ?? t(`${p}.notYet`)}</td>
                    <td className="pe-3">{l.used ?? t(`${p}.notYet`)}</td>
                    <td className="pe-3">{l.returned}</td>
                    <td className="pe-3">{l.returnPending}</td>
                    <td className="pe-3">{l.unresolved}</td>
                    <td className="space-y-1">
                      {l.blockers.length === 0 ? (
                        <Badge variant="secondary" data-testid="parts-resolved">{t(`${p}.resolved`)}</Badge>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {l.blockers.map((b) => (
                            <Badge key={b} variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400" data-testid={`blocker-${b}`}>
                              {t(`${p}.blockers.${b}`, { defaultValue: b })}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {l.shortfall > 0 ? <p className="text-xs text-muted-foreground" data-testid="parts-shortfall">{t(`${p}.shortfall`, { count: l.shortfall })}</p> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t font-medium">
                  <td className="py-2 pe-3">{t(`${p}.total`)}</td>
                  <td className="pe-3">{pr.totals.issued}</td>
                  <td className="pe-3">{pr.totals.received}</td>
                  <td className="pe-3">{pr.totals.used}</td>
                  <td className="pe-3">{pr.totals.returned}</td>
                  <td className="pe-3">{pr.totals.returnPending}</td>
                  <td className="pe-3">{pr.totals.unresolved}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ReviewHistoryList({ history }: { history: ReviewHistoryEntry[] }) {
  const { t, i18n } = useTranslation("station");
  const h = "internalWorkOrders.chain.history";
  // Append-only on the server (oldest first); newest first reads better, every round stays visible.
  const rows = [...history].reverse();
  return (
    <Card data-testid="review-history">
      <CardHeader><CardTitle className="text-base">{t(`${h}.title`)}</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(`${h}.empty`)}</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="border-s-2 ps-3 text-sm" data-testid="history-entry">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t(`${h}.stage.${r.stage}`, { defaultValue: r.stage })}</span>
                  <Badge variant={r.decision === "RETURNED" ? "destructive" : "secondary"} data-testid={`decision-${r.decision}`}>
                    {t(`${h}.decision.${r.decision}`, { defaultValue: r.decision })}
                  </Badge>
                  {r.internalTaskId != null ? <span className="text-xs text-muted-foreground">{t(`${h}.task`, { id: r.internalTaskId })}</span> : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  <span dir="auto">{r.actor?.fullName || "—"}</span>
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}` : ""}
                </p>
                <p className={r.comment ? "mt-1" : "mt-1 text-muted-foreground"} dir="auto">{r.comment ?? t(`${h}.noComment`)}</p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function InternalReviewChainPanel({ order }: { order: InternalWorkOrderItem }) {
  const { t } = useTranslation("station");
  const { hasPermission, permissions } = useAuth();
  const [comment, setComment] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [confirmReturn, setConfirmReturn] = useState(false);
  // synchronous guard: React state is not updated yet between two rapid clicks, so a double click would otherwise send twice
  const returnInFlight = useRef(false);
  const [serverLines, setServerLines] = useState<PartsReconciliationLine[]>([]);
  const opsConfirm = useOpsConfirmInternalWorkOrder();
  const opsReturn = useOpsReturnInternalWorkOrder();
  const finalClose = useFinalCloseInternalWorkOrder();
  const returnedDecision = useDecideReturnedInternalWorkOrder();
  const legacyReview = useReviewInternalWorkOrder();
  const legacyClose = useCloseInternalWorkOrder();
  const warehouseReturn = useWarehouseReturnInternalWorkOrder();

  const canReview = hasPermission("internal_work_orders.review") || hasPermission("internal_tasks.review");
  const canOps = hasPermission("internal_work_orders.ops_confirm");
  // The server gates final-close and legacy review by internal_work_orders.review specifically.
  // A technician session never gets management steps, even when an old role copy still carries `warehouse_return`.
  const canWarehouseReturn = hasPermission("internal_work_orders.warehouse_return") && !isExecutorOnly(permissions ?? []);
  const flags = orderActionFlags(order, { review: hasPermission("internal_work_orders.review"), opsConfirm: canOps, warehouseReturn: canWarehouseReturn });
  // Operations visibility is decided by the SERVER (permission key + role guard + reviewer rule); the key alone is only the fallback for older servers.
  const opsView = viewerOperations(order, canOps);
  const opsBlockedBySeparation = opsView.authoritative && opsView.reason === "SEPARATION_OF_DUTIES" && order.status === "AWAITING_OPS_CONFIRMATION";
  const wf = order.workflow;
  const busy = opsConfirm.isPending || opsReturn.isPending || finalClose.isPending || legacyReview.isPending || legacyClose.isPending || warehouseReturn.isPending || returnedDecision.isPending;

  const failure = (e: unknown) => {
    const code = e instanceof InternalOrderActionError ? e.code : null;
    const known = ERROR_CODES.find((c) => c === code);
    if (e instanceof InternalOrderActionError && e.code === "PARTS_UNRESOLVED") setServerLines(e.lines);
    const byStatus = e instanceof InternalOrderActionError ? ({ 403: "forbidden", 404: "notFound", 409: "conflict" } as Record<number, string>)[e.status ?? 0] : undefined;
    toast.error(known ? t(`internalWorkOrders.chain.errors.${known}`) : byStatus ? t(`internalWorkOrders.chain.errors.${byStatus}`) : e instanceof Error && e.message ? e.message : t("internalWorkOrders.chain.errors.generic"));
  };
  const done = (msg: string) => () => {
    setComment("");
    setServerLines([]);
    toast.success(msg);
  };

  const trimmed = comment.trim();
  const blockingLocal = !!order.partsReconciliation?.blocking || !!wf?.partsBlockingClosure;
  const blockingLines = (order.partsReconciliation?.lines ?? []).filter((l) => l.blockers.length > 0);
  const shownBlocking = blockingLines.length > 0 ? blockingLines : serverLines;
  const closeDisabled = busy || blockingLocal;
  // V1 warehouse-return is only a workflow step, but it must not be taken while issued parts are unreconciled (same rule as final closure).
  const returnBlocked = flags.warehouseReturn && (blockingLocal || serverLines.length > 0);
  const submitWarehouseReturn = () => {
    if (returnInFlight.current || warehouseReturn.isPending) return;
    returnInFlight.current = true;
    warehouseReturn.mutate({ id: order.id, returnNote: returnNote.trim() || undefined }, {
      onSettled: () => { returnInFlight.current = false; },
      onSuccess: () => { setConfirmReturn(false); setReturnNote(""); setServerLines([]); toast.success(t("internalWorkOrders.chain.warehouseReturn.done")); },
      onError: (e) => { setConfirmReturn(false); failure(e); },
    });
  };

  // ---- next-action banner (chain orders only)
  const actorIsMe = (a: ReviewChainActor | null) =>
    a === "MAINTENANCE_MANAGER" ? canReview : a === "OPERATIONS_MANAGER" ? (opsView.confirm || opsView.return) : a === "TECHNICIAN" ? !canReview && !(opsView.confirm || opsView.return) : false;
  const stageKey = wf && STAGE_KEYS.includes(wf.stage) ? wf.stage : null;
  // The server reports IN_EXECUTION as soon as the order is in progress, even when nobody holds its work yet.
  const awaitingAssignment = wf?.stage === "IN_EXECUTION" && !!order.tasks && !order.tasks.some((task) => task.status !== "CLOSED" && task.assignedUserId != null);
  // Reconciliation detail belongs to Maintenance; an Operations-only viewer just needs to know it is still open.
  const operationsOnly = canOps && !canReview;
  const showPartsTable = (flags.chain || flags.warehouseReturn) && !operationsOnly;
  const showPartsWarning = operationsOnly && flags.chain && blockingLocal && order.status !== "CLOSED" && order.status !== "CANCELLED";

  const hasActions = opsBlockedBySeparation || flags.opsConfirm || flags.opsReturn || flags.finalClose || flags.returnDecision || flags.legacyReview || flags.legacyClose || flags.warehouseReturn;
  const showHistory = flags.chain || (order.reviewHistory ?? []).length > 0;
  if (!flags.chain && !hasActions && !showHistory) return null;

  return (
    <div className="space-y-6" data-testid="review-chain-panel">
      {flags.chain && wf ? (
        <Card className="border-primary/40" data-testid="next-action-banner">
          <CardContent className="space-y-1 py-4 text-sm">
            <p className="font-medium">{t("internalWorkOrders.chain.bannerTitle")}</p>
            {stageKey ? <p data-testid="banner-stage">{t(`internalWorkOrders.chain.stage.${awaitingAssignment ? "AWAITING_ASSIGNMENT" : wf.returnedByOperations ? "RETURNED_BY_OPERATIONS" : stageKey}`)}</p> : null}
            {awaitingAssignment ? (
              <p className="text-muted-foreground" data-testid="banner-awaiting-assignment">{t("internalWorkOrders.chain.awaitingAssignment")}</p>
            ) : wf.nextActor ? (
              actorIsMe(wf.nextActor) ? (
                <p className="font-medium text-primary" data-testid="banner-you">{t("internalWorkOrders.chain.you")}</p>
              ) : (
                <p className="text-muted-foreground" data-testid="banner-waiting">
                  {t("internalWorkOrders.chain.waitingFor", { actor: t(`internalWorkOrders.chain.actor.${wf.nextActor}`) })}
                </p>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {flags.stuckLegacy && flags.legacyReview ? (
        <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="legacy-stuck-hint">{t("internalWorkOrders.chain.legacy.stuckHint")}</p>
      ) : null}

      {hasActions ? (
        <Card data-testid="order-actions">
          <CardContent className="space-y-4 py-4">
            {opsBlockedBySeparation ? (
              <p className="rounded-md border border-amber-500/60 p-3 text-sm text-amber-700 dark:text-amber-400" role="status" data-testid="ops-separation-note">
                {t("internalWorkOrders.chain.ops.separationNote")}
              </p>
            ) : null}

            {flags.opsConfirm || flags.opsReturn || flags.finalClose || flags.returnDecision ? (
              <div className="space-y-1">
                <Label htmlFor="chain-comment">{t("internalWorkOrders.chain.comment.label")}</Label>
                <Textarea
                  id="chain-comment"
                  dir="auto"
                  rows={3}
                  maxLength={2000}
                  value={comment}
                  placeholder={t("internalWorkOrders.chain.comment.placeholder")}
                  onChange={(e) => setComment(e.target.value)}
                  data-testid="chain-comment"
                />
                <p className="text-xs text-muted-foreground">
                  {flags.opsConfirm || flags.opsReturn ? t("internalWorkOrders.chain.comment.hintOps") : flags.returnDecision ? t("internalWorkOrders.chain.comment.hintReturned") : t("internalWorkOrders.chain.comment.hintClose")}
                </p>
              </div>
            ) : null}

            {flags.warehouseReturn ? (
              <div className="space-y-3" data-testid="warehouse-return-section">
                <p className="text-sm font-medium">{t("internalWorkOrders.chain.warehouseReturn.title")}</p>
                <p className="text-sm text-muted-foreground">{t("internalWorkOrders.chain.warehouseReturn.hint")}</p>
                <p className="text-xs text-muted-foreground" data-testid="warehouse-return-no-stock">{t("internalWorkOrders.chain.warehouseReturn.noStock")}</p>
                {returnBlocked ? (
                  <div className="space-y-2 rounded-md border border-amber-500/60 p-3" role="alert" data-testid="warehouse-return-blocked">
                    <p className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-4 w-4 shrink-0" /> {t("internalWorkOrders.chain.warehouseReturn.blockedTitle")}
                    </p>
                    <p className="text-xs text-muted-foreground">{t("internalWorkOrders.chain.warehouseReturn.blockedHint")}</p>
                    <BlockingLines lines={shownBlocking} />
                  </div>
                ) : null}
                <div className="space-y-1">
                  <Label htmlFor="warehouse-return-note">{t("internalWorkOrders.chain.warehouseReturn.noteLabel")}</Label>
                  <Textarea id="warehouse-return-note" dir="auto" rows={2} maxLength={2000} value={returnNote} onChange={(e) => setReturnNote(e.target.value)} data-testid="warehouse-return-note" />
                </div>
                <Button size="sm" className="gap-1" disabled={busy || returnBlocked} data-testid="warehouse-return" onClick={() => setConfirmReturn(true)}>
                  {warehouseReturn.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} {t("internalWorkOrders.chain.warehouseReturn.button")}
                </Button>
                <ConfirmDialog
                  open={confirmReturn}
                  onOpenChange={setConfirmReturn}
                  title={t("internalWorkOrders.chain.warehouseReturn.confirmTitle")}
                  description={t("internalWorkOrders.chain.warehouseReturn.confirmBody")}
                  confirmLabel={t("internalWorkOrders.chain.warehouseReturn.confirm")}
                  isPending={warehouseReturn.isPending}
                  onConfirm={submitWarehouseReturn}
                />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {flags.opsConfirm ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    className="gap-1"
                    data-testid="ops-confirm"
                    onClick={() => opsConfirm.mutate({ id: order.id, comment: trimmed || undefined }, { onSuccess: done(t("internalWorkOrders.chain.ops.confirmed")), onError: failure })}
                  >
                    {opsConfirm.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />} {t("internalWorkOrders.chain.ops.confirm")}
                  </Button>
              ) : null}
              {flags.opsReturn ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy || !trimmed}
                    className="gap-1"
                    data-testid="ops-return"
                    onClick={() => opsReturn.mutate({ id: order.id, comment: trimmed }, { onSuccess: done(t("internalWorkOrders.chain.ops.returned")), onError: failure })}
                  >
                    {opsReturn.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4 rtl:-scale-x-100" />} {t("internalWorkOrders.chain.ops.return")}
                  </Button>
              ) : null}
              {flags.returnDecision ? (
                <>
                  <Button
                    size="sm"
                    disabled={busy}
                    className="gap-1"
                    data-testid="resend-to-ops"
                    onClick={() => returnedDecision.mutate({ id: order.id, decision: "APPROVE", reviewNote: trimmed || undefined }, { onSuccess: done(t("internalWorkOrders.chain.returned.resent")), onError: failure })}
                  >
                    <CheckCircle className="h-4 w-4" /> {t("internalWorkOrders.chain.returned.resend")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy || !trimmed}
                    className="gap-1"
                    data-testid="return-to-technician"
                    onClick={() => returnedDecision.mutate({ id: order.id, decision: "REJECT", reviewNote: trimmed }, { onSuccess: done(t("internalWorkOrders.chain.returned.sentBack")), onError: failure })}
                  >
                    <RotateCcw className="h-4 w-4 rtl:-scale-x-100" /> {t("internalWorkOrders.chain.returned.toTechnician")}
                  </Button>
                </>
              ) : null}
              {flags.finalClose ? (
                <Button
                  size="sm"
                  disabled={closeDisabled}
                  className="gap-1"
                  data-testid="final-close"
                  onClick={() => finalClose.mutate({ id: order.id, comment: trimmed || undefined }, { onSuccess: done(t("internalWorkOrders.chain.finalClose.closed")), onError: failure })}
                >
                  {finalClose.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} {t("internalWorkOrders.chain.finalClose.button")}
                </Button>
              ) : null}
              {flags.legacyReview ? (
                <>
                  <Button
                    size="sm"
                    className="gap-1"
                    disabled={busy}
                    data-testid="legacy-approve"
                    onClick={() => legacyReview.mutate({ id: order.id, body: { decision: "APPROVE" } }, { onSuccess: () => toast.success(t("internalWorkOrders.detail.toasts.approved")), onError: (e) => toast.error(e instanceof Error ? e.message : t("internalWorkOrders.detail.toasts.reviewFailed")) })}
                  >
                    <CheckCircle className="h-4 w-4" /> {t("internalWorkOrders.detail.approve")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="gap-1"
                    disabled={busy}
                    data-testid="legacy-reject"
                    onClick={() => legacyReview.mutate({ id: order.id, body: { decision: "REJECT" } }, { onSuccess: () => toast.success(t("internalWorkOrders.detail.toasts.rejected")), onError: (e) => toast.error(e instanceof Error ? e.message : t("internalWorkOrders.detail.toasts.reviewFailed")) })}
                  >
                    <XCircle className="h-4 w-4" /> {t("internalWorkOrders.detail.reject")}
                  </Button>
                </>
              ) : null}
              {flags.legacyClose ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1"
                  disabled={busy}
                  data-testid="legacy-close"
                  onClick={() => legacyClose.mutate(order.id, { onSuccess: () => toast.success(t("internalWorkOrders.detail.toasts.closed")), onError: (e) => toast.error(e instanceof Error ? e.message : t("internalWorkOrders.detail.toasts.closeFailed")) })}
                >
                  <Lock className="h-4 w-4" /> {t("internalWorkOrders.detail.close")}
                </Button>
              ) : null}
            </div>

            {flags.opsConfirm && !trimmed ? (
              <p className="text-xs text-muted-foreground" data-testid="ops-return-hint">{t("internalWorkOrders.chain.ops.returnNeedsComment")}</p>
            ) : null}

            {flags.finalClose && (blockingLocal || serverLines.length > 0) ? (
              <div className="space-y-2 rounded-md border border-amber-500/60 p-3" role="alert" data-testid="close-blocked">
                <p className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {t("internalWorkOrders.chain.finalClose.blockedTitle")}
                </p>
                <p className="text-xs text-muted-foreground">{t("internalWorkOrders.chain.finalClose.blockedHint")}</p>
                <BlockingLines lines={shownBlocking} />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {showPartsWarning ? (
        <p className="flex items-center gap-2 rounded-md border border-amber-500/60 p-3 text-sm text-amber-700 dark:text-amber-400" role="status" data-testid="parts-unsettled-warning">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {t("internalWorkOrders.chain.parts.unsettledWarning")}
        </p>
      ) : null}
      {showPartsTable ? <PartsTable order={order} /> : null}
      {showHistory ? <ReviewHistoryList history={order.reviewHistory ?? []} /> : null}
    </div>
  );
}
