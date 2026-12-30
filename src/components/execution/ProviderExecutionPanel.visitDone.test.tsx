import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProviderExecutionPanel from "./ProviderExecutionPanel";

vi.mock("react-i18next", async (original) => ({ ...(await original<typeof import("react-i18next")>()), useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock("@/i18n/config", () => ({ default: {}, isRtl: () => false }));
vi.mock("@/api/config", () => ({ default: {} }));
let visits: unknown[] = [];
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey[0] === "provider-job-order-visits" ? visits : [] }),
}));

const render = (newVisitAllowed: boolean) =>
  renderToStaticMarkup(<ProviderExecutionPanel jobOrderId={1} status="IN_PROGRESS" viewerIsAssigned assignedOperators={[{ id: 1, name: "Op" }]} review={{ newVisitAllowed, rounds: [] } as never} />);

describe("BR5 #10 start work after a completed visit", () => {
  it("offers only the final report", () => {
    visits = [{ id: 1, status: "COMPLETED" }];
    const out = render(false);
    expect(out).not.toContain('data-testid="start-work"');
    expect(out).toContain('data-testid="visit-done"');
    expect(out).toContain('data-testid="final-report-form"');
  });
  it("does not offer check-in for a visit left open from before the completion", () => {
    visits = [{ id: 2, status: "DRAFT" }, { id: 1, status: "COMPLETED" }];
    expect(render(false)).not.toContain('data-testid="checkin-gps"');
  });
  it("offers a new visit when the server allows one (rework)", () => {
    visits = [{ id: 1, status: "COMPLETED" }];
    expect(render(true)).toContain('data-testid="start-work"');
  });
  it("asks whether the job is finished when ending a visit, and keeps the next visit available", () => {
    visits = [{ id: 1, status: "CHECKED_IN" }];
    expect(render(false)).toContain('data-testid="more-visits-needed"');
    visits = [{ id: 1, status: "COMPLETED" }];
    const out = render(true);
    expect(out).toContain('data-testid="start-work"');
    expect(out).toContain('data-testid="report-only-when-finished"');
  });
});
