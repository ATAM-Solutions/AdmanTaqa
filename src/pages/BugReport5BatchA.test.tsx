import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import station from "@/i18n/locales/en/station.json";
import tasks from "@/i18n/locales/en/tasks.json";
import warehouse from "@/i18n/locales/en/warehouse.json";
import common from "@/i18n/locales/en/common.json";
import { normalizeTaskDetail } from "@/api/services/taskDetailService";
import type { InternalWorkOrderItem } from "@/types/internalWorkOrder";

vi.mock("@/i18n/config", async () => {
  const { createInstance } = await import("i18next");
  const i = createInstance();
  await i.init({ lng: "en", resources: { en: {} }, interpolation: { escapeValue: false } });
  return { default: i, isRtl: () => false };
});
vi.mock("@/api/config", () => ({ default: {} }));
let perms: string[] = [];
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 265 }, hasPermission: (p: string) => perms.includes(p), organization: { id: 1, type: "FUEL_STATION" }, permissions: perms }),
}));

import InternalReviewChainPanel from "@/components/internal/InternalReviewChainPanel";
import TaskDetail from "./Tasks/TaskDetail";
import WarehouseRequests from "./Technician/WarehouseRequests";

const TECH = ["internal_tasks.update_status", "internal_tasks.read"];
const MM = ["internal_work_orders.review", "internal_tasks.review", "internal_tasks.read"];
const OPS = ["internal_work_orders.ops_confirm", "internal_work_orders.read"];

async function html(ui: React.ReactElement, seed: [unknown[], unknown][] = [], path = "/", route = "/") {
  const i = createInstance();
  await i.use(initReactI18next).init({ lng: "en", ns: ["station"], defaultNS: "station", resources: { en: { station, tasks, warehouse, common } }, interpolation: { escapeValue: false } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, data] of seed) qc.setQueryData(key, data);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}><I18nextProvider i18n={i}><MemoryRouter initialEntries={[path]}>
      <Routes><Route path={route} element={ui} /></Routes>
    </MemoryRouter></I18nextProvider></QueryClientProvider>,
  );
}

const order = (over: Record<string, unknown> = {}) => ({
  id: 99, title: "Monday", status: "IN_PROGRESS", workflowVersion: 2, tasks: [], reviewHistory: [],
  workflow: { version: 2, legacy: false, stage: "IN_EXECUTION", nextActor: "TECHNICIAN", partsBlockingClosure: false, canFinalClose: false },
  partsReconciliation: { hasIssuedParts: false, blocking: false, blockingLines: 0, totals: {}, lines: [] },
  ...over,
}) as unknown as InternalWorkOrderItem;

describe("#1 awaiting assignment", () => {
  const panel = (tasksOnOrder: unknown[]) => { perms = MM; return html(<InternalReviewChainPanel order={order({ tasks: tasksOnOrder })} />); };
  it("asks for a worker when no open task has one", async () => {
    const out = await panel([{ id: 118, status: "PENDING_ASSIGNMENT", assignedUserId: null }, { id: 1, status: "CLOSED", assignedUserId: 7 }]);
    expect(out).toContain(station.internalWorkOrders.chain.stage.AWAITING_ASSIGNMENT);
    expect(out).not.toContain(station.internalWorkOrders.chain.stage.IN_EXECUTION);
  });
  it("keeps the technician message once assigned", async () => {
    const out = await panel([{ id: 118, status: "ASSIGNED", assignedUserId: 7 }]);
    expect(out).toContain(station.internalWorkOrders.chain.stage.IN_EXECUTION);
    expect(out).not.toContain("banner-awaiting-assignment");
  });
});

describe("#6 reconciliation visibility", () => {
  const blocking = order({ status: "AWAITING_OPS_CONFIRMATION", partsReconciliation: { hasIssuedParts: true, blocking: true, blockingLines: 0, totals: {}, lines: [] } });
  it("Operations-only: no table, but still told parts are unsettled", async () => {
    perms = OPS;
    const out = await html(<InternalReviewChainPanel order={blocking} />);
    expect(out).not.toContain('data-testid="parts-reconciliation"');
    expect(out).toContain('data-testid="parts-unsettled-warning"');
  });
  it("Maintenance (also with ops_confirm) keeps the table", async () => {
    perms = [...MM, ...OPS];
    const out = await html(<InternalReviewChainPanel order={blocking} />);
    expect(out).toContain('data-testid="parts-reconciliation"');
  });
});

const task = (status: string, over: Record<string, unknown> = {}) => normalizeTaskDetail({
  id: 118, internalWorkOrderId: 99, assignedUserId: 265, status, InternalWorkOrder: { id: 99, title: "t", status: "IN_PROGRESS", workflowVersion: 2 }, ...over,
});
const taskPage = (who: string[], t: unknown) => {
  perms = who;
  return html(<TaskDetail />, [[["internal-task", "118"], t], [["spare-part-requests", "task", 118], []]], "/internal-tasks/118", "/internal-tasks/:id");
};

describe("#2 requests above the decision box", () => {
  it("reviewer sees the requested parts before Approve / Reject", async () => {
    const out = await taskPage(MM, task("PENDING_APPROVAL", { assignedUserId: 7, pendingStatus: "WAITING_PARTS" }));
    expect(out.indexOf('data-testid="spare-part-requests"')).toBeGreaterThan(-1);
    expect(out.indexOf('data-testid="spare-part-requests"')).toBeLessThan(out.indexOf('data-testid="review-approve"'));
    expect(out.split('data-testid="spare-part-requests"').length).toBe(2);
  });
});

describe("#4 after the server moved the task back to work", () => {
  it("offers pause, more parts and completion, and no Resume", async () => {
    const out = await taskPage(TECH, task("IN_PROGRESS"));
    for (const id of ["action-pause", "action-parts", "action-complete"]) expect(out).toContain(`data-testid="${id}"`);
    expect(out).not.toContain('data-testid="action-resume"');
  });
});

describe("#3 warehouse request title", () => {
  it("leads with the task name", async () => {
    perms = ["warehouse.read", "warehouse_orders.read"];
    const out = await html(<WarehouseRequests />, [[["warehouse-requests", 1, ""], { total: 1, page: 1, limit: 20, items: [{ id: 84, status: "CLOSED", workOrderTitle: "Monday", itemCount: 1, createdAt: null, stationName: null, warehouseName: null }] }]]);
    expect(out.replace(/<!-- -->/g, "")).toContain("<bdi>Monday</bdi> — Request #84");
  });
});
