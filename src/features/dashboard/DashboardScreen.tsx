import { useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { TourInvitation } from "@/features/tour/TourInvitation";
import {
  ScreenHeader,
  SettingsButton,
  SegmentedControl,
} from "@/components/ui/design";
import { CashFlowSection } from "./CashFlowSection";
import { useDashboardSummary } from "./useDashboardSummary";
import type { SelectedMonth } from "./types";
import { DashboardSkeleton } from "./components/DashboardSkeleton";
import { DashboardError } from "./components/DashboardError";
import { UrgentNotice } from "./components/UrgentNotice";
import { CardBudgetsSection, FortnightSection, ProjectedBalanceSection, CategoryAveragesSection } from "./components/PlanningSections";
import { MsiDebtSection } from "./components/MsiDebtSection";
import { RecentTransactionsSection } from "./components/RecentTransactionsSection";

export function DashboardScreen(): React.JSX.Element {
  const [view, setView] = useState<"spending" | "cash">(() => {
    try { return localStorage.getItem("finance-dashboard-view") === "cash" ? "cash" : "spending"; }
    catch { return "spending"; }
  });
  const changeView = (value: string) => {
    const next = value === "cash" ? "cash" : "spending";
    setView(next);
    try { localStorage.setItem("finance-dashboard-view", next); } catch { /* Optional preference. */ }
  };
  const [selectedMonth, setSelectedMonth] = useState<SelectedMonth>("current");
  const { summary, isLoading, error, retry } = useDashboardSummary(selectedMonth);

  const monthOptions = [
    { value: "current", label: summary?.currentMonthLabel ?? "Actual" },
    { value: "next", label: summary?.nextMonthLabel ?? "Siguiente" },
  ];

  if (error) {
    return (
      <PageContainer bare>
        <DashboardError onRetry={retry} />
      </PageContainer>
    );
  }

  return (
    <PageContainer bare>
      {isLoading || !summary ? (
        <DashboardSkeleton />
      ) : (
        <div className="flex min-w-0 flex-col gap-5">
          {summary.urgentPayment ? (
            <UrgentNotice payment={summary.urgentPayment} currency={summary.currency} />
          ) : null}

          <ScreenHeader
            title="Mis finanzas"
            eyebrow={summary.longDate}
            right={<SettingsButton />}
          />

          <SegmentedControl aria-label="Vista de finanzas" options={[{value:"spending",label:"Gastos"},{value:"cash",label:"Flujo de efectivo"}]} value={view} onChange={changeView} />

          <SegmentedControl
            aria-label="Mes del presupuesto"
            options={monthOptions}
            value={selectedMonth}
            onChange={(value) => setSelectedMonth(value as SelectedMonth)}
          />

          {view === "cash" ? <CashFlowSection key={selectedMonth} date={summary.refDate} /> : <>
          <CardBudgetsSection summary={summary} />
          <TourInvitation />
          <FortnightSection summary={summary} />
          <ProjectedBalanceSection summary={summary} />
          <CategoryAveragesSection summary={summary} />

          <RecentTransactionsSection summary={summary} />
          <MsiDebtSection summary={summary} />
          </>}
        </div>
      )}
    </PageContainer>
  );
}
