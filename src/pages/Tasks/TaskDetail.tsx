import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import ActivityTimeline from "@/components/ActivityTimeline";
import PartsReconciliationPanel from "@/components/warehouse/PartsReconciliationPanel";
import SparePartRequestsPanel from "@/components/warehouse/SparePartRequestsPanel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchTaskPartsOrders } from "@/api/services/warehouseService";
import { toast } from "sonner";
import { ChevronLeft, Loader2, Paperclip } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SparePartsPicker from "@/components/SparePartsPicker";
import { isSelectionValid, partsFormState, selectionToItems, type PartSelection } from "@/lib/spareParts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import TaskProgress from "@/components/TaskProgress";
import { isCompletionApprovedForTechnician, isCompletionAwaitingReview } from "@/lib/technicianProgress";
import { DashboardLoadError } from "@/components/DashboardLoadError";
import { useAuth } from "@/context/AuthContext";
import {
  TaskActionError,
  fetchTaskDetail,
  fetchTaskSpareParts,
  submitTaskReview,
  submitTaskStatus,
  uploadTaskAttachment,
  type TaskDetailData,
  type TaskStatusBody,
} from "@/api/services/taskDetailService";
import { getApiErrorMessage } from "@/lib/utils";
import { CHAIN_APPROVED_TASK_STATUSES, chainHandoffStatus, reviewReturnNeedsComment, techActionsForOrder } from "@/lib/internalReviewChain";
import ReportAttachmentTile from "@/components/ReportAttachmentTile";

type TechAction = {
  id: string;
  target: string;
  /** Free-text field the server needs / accepts for this step. */
  field?: { name: keyof TaskStatusBody; required?: boolean };
  extraField?: { name: keyof TaskStatusBody; required?: boolean };
  variant?: "default" | "outline";
};

/** The established backend workflow, per current status (server enforces the same transitions). */
const TECH_ACTIONS: Record<string, TechAction[]> = {
  ASSIGNED: [{ id: "accept", target: "ACCEPTED" }],
  ACCEPTED: [{ id: "arrive", target: "IN_PROGRESS" }],
  IN_PROGRESS: [
    { id: "inspect", target: "INSPECTING", field: { name: "inspectionNotes", required: true }, variant: "outline" },
    { id: "parts", target: "WAITING_PARTS", field: { name: "message" }, variant: "outline" },
    { id: "pause", target: "PAUSED", variant: "outline" },
    { id: "complete", target: "COMPLETED", field: { name: "completionReport", required: true } },
  ],
  INSPECTING: [
    { id: "resume", target: "IN_PROGRESS", variant: "outline" },
    { id: "parts", target: "WAITING_PARTS", field: { name: "message" }, variant: "outline" },
    { id: "complete", target: "COMPLETED", field: { name: "completionReport", required: true } },
  ],
  PAUSED: [{ id: "resume", target: "IN_PROGRESS" }],
  WAITING_PARTS: [
    { id: "resume", target: "IN_PROGRESS", variant: "outline" },
    { id: "complete", target: "COMPLETED", field: { name: "completionReport", required: true } },
  ],
  COMPLETED: [
    { id: "returnMaterials", target: "RETURNING_MATERIALS", field: { name: "returnReportProblem", required: true }, extraField: { name: "returnReportWorkPerformed", required: true }, variant: "outline" },
    { id: "submitReview", target: "UNDER_REVIEW" },
  ],
  RETURNING_MATERIALS: [{ id: "submitReview", target: "UNDER_REVIEW" }],
};

const STABLE_CODES = [
  "TASK_ALREADY_APPROVED",
  "COMPLETION_ALREADY_APPROVED",
  "TASK_NOT_PENDING_APPROVAL",
  "TASK_NOT_REVIEWABLE",
  "TASK_ALREADY_CLOSED",
  "BRANCH_ACCESS_DENIED",
  "INSUFFICIENT_PERMISSIONS",
  "COMMENT_REQUIRED",
  "PARTS_UNRESOLVED",
  "WORK_ORDER_NOT_AWAITING_OPS_CONFIRMATION",
  "WORK_ORDER_NOT_AWAITING_FINAL_CLOSURE",
  "WORK_ORDER_LEGACY_WORKFLOW",
  "WORK_ORDER_REVIEW_CHAIN",
  "NOT_ASSIGNED_TECHNICIAN",
  "ORDER_NOT_RECEIVED",
  "INVALID_USED_QUANTITY",
] as const;

const httpStatusOf = (e: unknown) => (e instanceof TaskActionError ? e.status : null);

export default function TaskDetail() {
  const { t, i18n } = useTranslation("tasks");
  const { t: tWh } = useTranslation("warehouse");
  const { id } = useParams<{ id: string }>();
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["internal-task", id];
  const inFlight = useRef(false);
  const [openAction, setOpenAction] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState("");
  const [uploadCategory] = useState("DURING");
  const [partsSelection, setPartsSelection] = useState<PartSelection>({});
  const [partsWarehouse, setPartsWarehouse] = useState<number | null>(null);
  // approving a parts request can ask the reviewer to pick the warehouse when several serve the station
  const [approveWarehouses, setApproveWarehouses] = useState<{ id: number; name: string }[] | null>(null);
  const [approveWarehouseId, setApproveWarehouseId] = useState<string>("");

  const taskQuery = useQuery<TaskDetailData, TaskActionError>({
    queryKey,
    queryFn: () => fetchTaskDetail(id as string),
    enabled: !!id,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const task = taskQuery.data;

  // a status change or review also changes the task's activity: reload both so the new entry (with its parts) shows at once
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["activity"] });
    await queryClient.invalidateQueries({ queryKey: ["spare-part-requests"] });
    await queryClient.invalidateQueries({ queryKey });
  };

  // the warehouse catalogue is fetched only when the technician opens the parts request
  const catalogue = useQuery({
    queryKey: ["task-spare-parts", id],
    queryFn: () => fetchTaskSpareParts(id as string),
    enabled: !!id && openAction === "parts",
    retry: false,
    staleTime: 60_000,
  });
  const catalogueWarehouses = (catalogue.data ?? []).filter((w) => w.items.length > 0);
  // no catalogue to pick from (no warehouse or no parts yet, or it could not be loaded): the written request still works
  const [partsManual, setPartsManual] = useState(false);
  const partsState = partsFormState(catalogue, catalogueWarehouses.length, partsManual);
  const pickerUsable = partsState === "picker";
  const catalogueStatus = catalogue.error instanceof TaskActionError ? catalogue.error.status : null;

  /** One guarded runner for every mutation: no double submit, stale-state errors become a refresh. */
  const run = useMutation({
    mutationFn: async (fn: () => Promise<void>) => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        await fn();
      } finally {
        inFlight.current = false;
      }
    },
    onError: (e) => {
      const code = e instanceof TaskActionError ? e.code : null;
      if (e instanceof TaskActionError && code === "WAREHOUSE_SELECTION_REQUIRED") {
        const c = (e.details as { candidates?: { id: number; name: string }[] } | null)?.candidates;
        if (Array.isArray(c) && c.length > 0) {
          setApproveWarehouses(c);
          return;
        }
      }
      const known = STABLE_CODES.find((c) => c === code);
      toast.error(known ? t(`errors.${known}`) : getApiErrorMessage(e, t("errors.generic")));
      // 409/403/404 mean our view is stale or we may not act: reload the truth rather than leave old buttons.
      const status = httpStatusOf(e);
      if (status === 409 || status === 403 || status === 404) void refresh();
    },
    onSuccess: async () => {
      setOpenAction(null);
      setPartsSelection({});
      setFields({});
      setReviewNote("");
      setApproveWarehouses(null);
      setApproveWarehouseId("");
      await refresh();
    },
  });
  const busy = run.isPending;

  if (!id) return null;

  const status = httpStatusOf(taskQuery.error);
  const isAssignee = !!task && task.assignedUserId != null && task.assignedUserId === user?.id;
  const canExecute = isAssignee && hasPermission("internal_tasks.update_status");
  const canReview = hasPermission("internal_tasks.review");
  const canUpload = (isAssignee || canReview) && hasPermission("internal_tasks.upload");
  const stationName = task?.station ? (i18n.language.startsWith("ar") ? task.station.nameAr ?? task.station.nameEn : task.station.nameEn ?? task.station.nameAr) : null;

  const workflowVersion = task?.order?.workflowVersion ?? 1;
  const isChain = reviewReturnNeedsComment(workflowVersion);
  // chain orders: the manager's approval hands the order on, so the technician has no second "submit for review" step
  const completionApproved = isCompletionApprovedForTechnician(task?.progress);
  const completionSubmitted = isCompletionAwaitingReview(task?.progress);
  // V1 orders still accept a second "submit for review" at API level, but once the Maintenance Manager approved the report the
  // technician's part is over (the manager reviews the order directly), so the button is not offered.
  const techActions = canExecute && task
    ? techActionsForOrder(TECH_ACTIONS[task.status] ?? [], workflowVersion).filter((a) => !(completionApproved && task.status === "COMPLETED" && a.id === "submitReview"))
    : [];
  const technicianView = !!task && isAssignee && !canReview;
  const pendingReview = canReview && task?.status === "PENDING_APPROVAL";
  const submittedReview = canReview && task?.status === "UNDER_REVIEW";
  const alreadyApproved = submittedReview && !!task?.progress?.reviewedAt;
  // chain orders: sending a technician report back needs a written reason (the server answers COMMENT_REQUIRED otherwise)
  // a returned parts request also needs a written reason (the server answers COMMENT_REQUIRED otherwise)
  const returnBlocked = (isChain || (pendingReview && task?.pendingStatus === "WAITING_PARTS")) && !reviewNote.trim();
  const approveBlocked = pendingReview && approveWarehouses != null && !approveWarehouseId;
  const handoff = isChain ? chainHandoffStatus(task?.order?.status) : null;
  // an approved completion on a chain order is read-only: no return-materials / resubmit (parts are settled from the warehouse request)
  const chainApprovedReadOnly = !!task && ((isChain && (CHAIN_APPROVED_TASK_STATUSES as readonly string[]).includes(task.status)) || (completionApproved && techActions.length === 0));

  const doStatus = (a: TechAction) => {
    const body: TaskStatusBody = { status: a.target };
    for (const f of [a.field, a.extraField]) {
      if (f) {
        const v = (fields[`${a.id}.${f.name}`] ?? "").trim();
        if (f.required && !v) return;
        if (v) (body as unknown as Record<string, string>)[f.name] = v;
      }
    }
    if (a.id === "parts" && pickerUsable) {
      if (!isSelectionValid(partsSelection)) return;
      body.requestedItems = selectionToItems(partsSelection);
    }
    run.mutate(() => submitTaskStatus(id, body));
  };

  return (
    <div className="space-y-6 p-4 md:p-8">
      <Button variant="ghost" asChild>
        <Link to={task?.order && !canExecute ? `/internal-work-orders/${task.order.id}` : "/my-tasks"} className="gap-2">
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t("back")}
        </Link>
      </Button>

      {taskQuery.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" /> {t("loading")}
        </p>
      ) : taskQuery.isError && !task ? (
        status === 403 || status === 404 ? (
          <p className="text-destructive" role="alert" data-testid="task-no-access">
            {status === 404 ? t("notFound") : t("noAccess")}
          </p>
        ) : (
          <DashboardLoadError error={taskQuery.error} fallbackMessage={t("loadFailed")} onRetry={() => taskQuery.refetch()} />
        )
      ) : task ? (
        <>
          {taskQuery.isError ? (
            <DashboardLoadError error={taskQuery.error} fallbackMessage={t("loadFailed")} onRetry={() => taskQuery.refetch()} hasPreviousData />
          ) : null}

          <Card>
            <CardHeader className="space-y-1">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <CardTitle className="text-xl" dir="auto">{task.order?.title ?? t("untitled", { id: task.id })}</CardTitle>
                <Badge data-testid="task-status" variant="secondary">{t(`status.${task.status}`, { defaultValue: task.status })}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">#{task.id}</p>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <div data-testid="task-station">
                <p className="text-xs text-muted-foreground">{t("fields.station")}</p>
                <p dir="auto">{stationName ?? t("fields.none")}</p>
                {task.station?.address ? <p className="text-xs text-muted-foreground" dir="auto">{task.station.address}</p> : null}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("fields.assignee")}</p>
                <p dir="auto">{task.assignee ?? t("fields.none")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("fields.assignedBy")}</p>
                <p dir="auto">{task.assignedBy ?? t("fields.none")}</p>
              </div>
              {task.order?.id ? (
                <div>
                  <p className="text-xs text-muted-foreground">{t("fields.order")}</p>
                  {!isAssignee || hasPermission("internal_work_orders.review") || hasPermission("internal_tasks.assign") ? (
                    <Link className="underline" to={`/internal-work-orders/${task.order.id}`}>#{task.order.id}</Link>
                  ) : (
                    <p>#{task.order.id}</p>
                  )}
                </div>
              ) : null}
              {task.notes ? (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">{t("fields.notes")}</p>
                  <p dir="auto">{task.notes}</p>
                </div>
              ) : null}
              {task.pendingInspectionNotes || task.inspectionNotes || task.status === "INSPECTING" || task.pendingStatus === "INSPECTING" ? (
                <div className="sm:col-span-2" data-testid="inspection-notes">
                  <p className="text-xs text-muted-foreground">
                    {task.pendingInspectionNotes ? t("fields.pendingInspectionNotes") : t("fields.inspectionNotes")}
                  </p>
                  {task.pendingInspectionNotes || task.inspectionNotes ? (
                    <p dir="auto" className="whitespace-pre-wrap">{task.pendingInspectionNotes ?? task.inspectionNotes}</p>
                  ) : (
                    <p className="text-muted-foreground">{t("fields.noInspectionNotes")}</p>
                  )}
                </div>
              ) : null}
              {task.pendingCompletionReport ? (
                <div className="sm:col-span-2" data-testid="pending-completion-report">
                  <p className="text-xs text-muted-foreground">{t("fields.pendingCompletionReport")}</p>
                  <p dir="auto" className="whitespace-pre-wrap">{task.pendingCompletionReport}</p>
                </div>
              ) : null}
              {task.completionReport ? (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">{t("fields.completionReport")}</p>
                  <p dir="auto" className="whitespace-pre-wrap">{task.completionReport}</p>
                </div>
              ) : null}
              {task.pendingReturnReport ? (
                <div className="sm:col-span-2" data-testid="pending-return-report">
                  <p className="text-xs text-muted-foreground">{t("fields.pendingReturnReport")}</p>
                  <p dir="auto" className="whitespace-pre-wrap">{task.pendingReturnReport}</p>
                </div>
              ) : null}
              {([
                ["materialsUsedSummary", task.materialsUsedSummary, "fields.materialsUsedSummary"],
                ["materialsReturnedSummary", task.materialsReturnedSummary, "fields.materialsReturnedSummary"],
                ["returnReportProblem", task.returnReportProblem, "fieldLabels.returnReportProblem"],
                ["returnReportWorkPerformed", task.returnReportWorkPerformed, "fieldLabels.returnReportWorkPerformed"],
              ] as const).filter(([, v]) => !!v).map(([k, v, label]) => (
                <div key={k} className="sm:col-span-2" data-testid={`task-${k}`}>
                  <p className="text-xs text-muted-foreground">{t(label)}</p>
                  <p dir="auto" className="whitespace-pre-wrap">{v}</p>
                </div>
              ))}
              {task.reopenReason && task.status === "IN_PROGRESS" ? (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">{t("fields.reopenReason")}</p>
                  <p dir="auto">{task.reopenReason}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {isAssignee ? <TaskPartsUsage taskId={task.id} /> : null}

          <Card>
            <CardHeader><CardTitle className="text-base">{t("progress.title")}</CardTitle></CardHeader>
            <CardContent><TaskProgress progress={task.progress} technician={technicianView} /></CardContent>
          </Card>

          {handoff ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status" data-testid="order-handoff">
              {handoff === "AWAITING_OPS_CONFIRMATION" ? t("review.handedToOps") : t("review.handedToFinal")}
            </p>
          ) : null}

          {canReview ? <SparePartRequestsPanel root="task" id={task.id} onChanged={refresh} /> : null}

          {(techActions.length > 0 || pendingReview || submittedReview || (canExecute && (task.status === "PENDING_APPROVAL" || chainApprovedReadOnly))) && (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("actions.title")}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {canExecute && task.status === "PENDING_APPROVAL" && !completionApproved ? (
                  <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="task-waiting-manager">{completionSubmitted ? t("actions.completionSubmitted") : t("actions.waitingManager")}</p>
                ) : null}

                {canExecute && chainApprovedReadOnly ? (
                  <p className="text-sm text-muted-foreground" data-testid="task-chain-no-submit">{t("actions.completionApproved")}</p>
                ) : null}

                {techActions.length > 0 ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {techActions.map((a) => (
                        <Button
                          key={a.id}
                          size="sm"
                          variant={a.variant ?? "default"}
                          disabled={busy}
                          data-testid={`action-${a.id}`}
                          onClick={() => (a.field ? setOpenAction(openAction === a.id ? null : a.id) : doStatus(a))}
                        >
                          {t(`actions.${a.id}`)}
                        </Button>
                      ))}
                    </div>
                    {techActions
                      .filter((a) => a.field && openAction === a.id)
                      .map((a) => (
                        <div key={a.id} className="space-y-3 rounded-md border p-3" data-testid={`form-${a.id}`}>
                          {a.id === "parts" && partsState === "loading" ? <p className="text-sm text-muted-foreground" role="status" data-testid="parts-loading">{t("partsPicker.loading")}</p> : null}
                          {a.id === "parts" && partsState === "error" ? (
                            <Alert variant="destructive" data-testid="parts-error">
                              <AlertTitle>{t("partsPicker.errorTitle")}</AlertTitle>
                              <AlertDescription className="space-y-2">
                                <p>{catalogueStatus === 401 || catalogueStatus === 403 ? t("partsPicker.noAccess") : t("partsPicker.loadFailed")}</p>
                                <div className="flex flex-wrap gap-2">
                                  <Button type="button" size="sm" variant="outline" onClick={() => void catalogue.refetch()} disabled={catalogue.isFetching} data-testid="parts-retry">{t("partsPicker.retry")}</Button>
                                  <Button type="button" size="sm" variant="ghost" onClick={() => setPartsManual(true)} data-testid="parts-write-instead">{t("partsPicker.writeInstead")}</Button>
                                </div>
                              </AlertDescription>
                            </Alert>
                          ) : null}
                          {a.id === "parts" && partsState === "empty" ? (
                            <Alert data-testid="parts-empty-catalogue">
                              <AlertTitle>{t("partsPicker.emptyTitle")}</AlertTitle>
                              <AlertDescription>{t("partsPicker.emptyCatalogue")}</AlertDescription>
                            </Alert>
                          ) : null}
                          {a.id === "parts" && pickerUsable ? (
                            <SparePartsPicker
                              warehouses={catalogueWarehouses}
                              value={partsSelection}
                              onChange={setPartsSelection}
                              warehouseId={partsWarehouse ?? catalogueWarehouses[0].id}
                              onWarehouseChange={setPartsWarehouse}
                            />
                          ) : null}
                          {[a.field, a.extraField].filter(Boolean).filter(() => a.id !== "parts" || partsState === "picker" || partsState === "empty" || partsState === "manual").map((f) => (
                            <div key={f!.name} className="space-y-1">
                              <Label htmlFor={`${a.id}-${f!.name}`}>{a.id === "parts" && pickerUsable ? t("partsPicker.note") : t(`fieldLabels.${f!.name}`)}</Label>
                              <Textarea
                                id={`${a.id}-${f!.name}`}
                                dir="auto"
                                value={fields[`${a.id}.${f!.name}`] ?? ""}
                                onChange={(e) => setFields((p) => ({ ...p, [`${a.id}.${f!.name}`]: e.target.value }))}
                                maxLength={2000}
                              />
                            </div>
                          ))}
                          <Button
                            size="sm"
                            disabled={
                              busy ||
                              (a.id === "parts" && (partsState === "loading" || partsState === "error" || (pickerUsable ? !isSelectionValid(partsSelection) : !(fields["parts.message"] ?? "").trim()))) ||
                              [a.field, a.extraField].some((f) => f?.required && !(fields[`${a.id}.${f.name}`] ?? "").trim())
                            }
                            onClick={() => doStatus(a)}
                            data-testid={`submit-${a.id}`}
                          >
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t(`actions.${a.id}Submit`)}
                          </Button>
                        </div>
                      ))}
                  </div>
                ) : null}

                {pendingReview || submittedReview ? (
                  <div className="space-y-3" data-testid="review-panel">
                    <p className="text-sm">
                      {pendingReview
                        ? t("review.pendingPrompt", { stage: task.pendingStatus ? t(`status.${task.pendingStatus}`, { defaultValue: task.pendingStatus }) : "" })
                        : alreadyApproved
                          ? t("review.alreadyApproved")
                          : t("review.submittedPrompt")}
                    </p>
                    <div className="space-y-1">
                      <Label htmlFor="review-note">{isChain ? t("review.noteRequired") : t("review.note")}</Label>
                      <Textarea id="review-note" dir="auto" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={2000} />
                      {returnBlocked ? <p className="text-xs text-muted-foreground" data-testid="review-return-hint">{t("review.returnNeedsNote")}</p> : null}
                    </div>
                    {pendingReview && approveWarehouses ? (
                      <div className="space-y-1" data-testid="approve-warehouse-choice">
                        <Label>{tWh("sparePartRequests.chooseWarehouseTitle")}</Label>
                        <p className="text-xs text-muted-foreground">{tWh("sparePartRequests.chooseWarehouseHint")}</p>
                        <Select value={approveWarehouseId} onValueChange={setApproveWarehouseId}>
                          <SelectTrigger><SelectValue placeholder={tWh("chooseWarehousePlaceholder")} /></SelectTrigger>
                          <SelectContent>
                            {approveWarehouses.map((w) => (<SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {!alreadyApproved ? (
                        <Button
                          size="sm"
                          disabled={busy || approveBlocked}
                          data-testid="review-approve"
                          onClick={() =>
                            run.mutate(() =>
                              submitTaskReview(
                                id,
                                pendingReview
                                  ? { kind: "pending", decision: "APPROVE_UPDATE", message: reviewNote.trim() || undefined, warehouseId: approveWarehouseId ? Number(approveWarehouseId) : undefined }
                                  : { kind: "submitted", decision: "APPROVE", message: reviewNote.trim() || undefined }
                              )
                            )
                          }
                        >
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("review.approve")}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy || returnBlocked}
                        data-testid="review-reject"
                        onClick={() =>
                          run.mutate(() =>
                            submitTaskReview(
                              id,
                              pendingReview
                                ? { kind: "pending", decision: "REJECT_UPDATE", message: reviewNote.trim() || undefined }
                                : { kind: "submitted", decision: "REJECT", message: reviewNote.trim() || undefined, reopenReason: reviewNote.trim() || undefined }
                            )
                          )
                        }
                      >
                        {t("review.reject")}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle className="text-base">{t("attachments.title")}</CardTitle>
              {canUpload ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm underline">
                  <Paperclip className="h-4 w-4" />
                  {t("attachments.add")}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="sr-only"
                    data-testid="attachment-input"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) run.mutate(() => uploadTaskAttachment(id, file, uploadCategory));
                    }}
                  />
                </label>
              ) : null}
            </CardHeader>
            <CardContent>
              {task.attachments.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="attachments-empty">{t("attachments.empty")}</p>
              ) : (
                <ul className="flex flex-wrap gap-3" data-testid="attachments-list">
                  {task.attachments.map((a) => (
                    <li key={a.id}>
                      <ReportAttachmentTile
                        attachment={{ id: a.id, fileUrl: a.url ?? "", fileType: a.fileType ?? "OTHER", caption: a.caption }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {!canReview ? <SparePartRequestsPanel root="task" id={task.id} onChanged={refresh} /> : null}

          <Card>
            <CardHeader><CardTitle className="text-base">{t("activity.title")}</CardTitle></CardHeader>
            <CardContent>
              <ActivityTimeline root="task" id={task.id} defaultOrder="desc" />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

/** The assigned technician's spare-parts reconciliation for this task — reachable even after the task / work order moved on. */
function TaskPartsUsage({ taskId }: { taskId: number }) {
  const { t } = useTranslation("warehouse");
  const qc = useQueryClient();
  const key = ["task-parts-orders", taskId];
  const q = useQuery({ queryKey: key, queryFn: () => fetchTaskPartsOrders(taskId), retry: false, refetchOnWindowFocus: false });
  if (!q.data || q.data.length === 0) return null;
  return (
    <Card data-testid="task-parts-usage">
      <CardHeader><CardTitle className="text-base">{t("usage.sectionTitle")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {q.data.map((o) => (
          <PartsReconciliationPanel
            key={o.id}
            order={o}
            showRequestLink
            onChanged={async () => {
              await qc.invalidateQueries({ queryKey: key });
              await qc.invalidateQueries({ queryKey: ["warehouse-order", String(o.id)] });
            }}
          />
        ))}
      </CardContent>
    </Card>
  );
}
