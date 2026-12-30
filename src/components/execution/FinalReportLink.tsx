import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown once the external work is technically closed. */
export default function FinalReportLink({ to }: { to: string }) {
  const { t } = useTranslation("finalReport");
  return (
    <Button asChild variant="outline" className="w-fit">
      <Link to={to} data-testid="open-final-report"><FileText className="me-2 h-4 w-4" aria-hidden />{t("open")}</Link>
    </Button>
  );
}
