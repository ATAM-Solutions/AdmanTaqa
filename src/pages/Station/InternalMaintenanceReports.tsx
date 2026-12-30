import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchInternalWorkOrders } from "@/api/services/internalWorkOrderService";

const LIMIT = 20;

export default function InternalMaintenanceReports() {
  const { t } = useTranslation("station");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["internal-work-orders", "reports", page],
    queryFn: () => fetchInternalWorkOrders({ status: "AWAITING_FINAL_CLOSURE,CLOSED", page, limit: LIMIT }),
    retry: false,
  });
  const items = data?.items ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / LIMIT));

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("internalWorkOrders.reports.title")}</h1>
        <p className="text-muted-foreground">{t("internalWorkOrders.reports.subtitle")}</p>
      </div>
      <Card className="p-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        ) : isError ? (
          <p className="text-sm text-destructive" role="alert">{t("internalWorkOrders.reports.loadFailed")}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("internalWorkOrders.reports.empty")}</p>
        ) : (
          <ul className="space-y-2" data-testid="maintenance-report-list">
            {items.map((wo) => (
              <li key={wo.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" data-testid="maintenance-report-item">
                <div className="min-w-0">
                  <bdi className="font-medium">{wo.title}</bdi>
                  <span className="ms-2 text-xs text-muted-foreground">{t("internalWorkOrders.reviewQueueOrderId", { id: wo.id })}</span>
                  <div className="mt-1">
                    <Badge variant="secondary">{t(`internalWorkOrders.statusLabels.${wo.status}`, { defaultValue: wo.status })}</Badge>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" asChild>
                    <Link to={`/internal-work-orders/${wo.id}`}>{t("internalWorkOrders.reports.order")}</Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/reports/work-orders/${wo.id}`} data-testid="open-report">{t("internalWorkOrders.reports.report")}</Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 ? (
          <div className="mt-4 flex items-center justify-between">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹</Button>
            <span className="text-xs text-muted-foreground">{page} / {pages}</span>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>›</Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
