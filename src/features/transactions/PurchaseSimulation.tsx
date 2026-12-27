import { useId, useState } from "react";
import { Calculator, ChevronDown } from "lucide-react";
import type { IncomeSchedule } from "@/db/schemas";
import { simulatePurchase, type PurchaseDraft } from "@/engine/purchaseSimulation";
import { isInternal, type PlanningData } from "@/engine/planning";
import { formatDate, formatMonth } from "@/lib/date/format";
import { formatCurrency } from "@/lib/money/format";
import { PaperCard } from "@/components/ui/design";

export interface PurchaseSimulationContext {
  data: PlanningData;
  income?: IncomeSchedule | undefined;
}

export function PurchaseSimulation({ data, income, draft }: PurchaseSimulationContext & { draft: PurchaseDraft }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  if (draft.type === "income" || isInternal(draft.category)) return null;
  const result = open ? simulatePurchase(data, draft, income) : null;

  return (
    <PaperCard className="bg-accent-card px-5">
      <button
        type="button"
        className="flex min-h-14 w-full items-center gap-2 rounded-md text-left text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Calculator className="size-4" aria-hidden />
        Simular compra
        <ChevronDown className={`ml-auto size-4 ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <div id={panelId} hidden={!open} className="space-y-3 border-t border-border-subtle pb-4 pt-3 text-sm">
        {result?.status === "incomplete" ? <p className="text-muted">{result.hint}</p> : null}
        {result?.status === "ready" ? (
          <ProjectionDetails result={result} currency={data.currency ?? "MXN"} />
        ) : null}
      </div>
    </PaperCard>
  );
}

type ReadyProjection = Extract<ReturnType<typeof simulatePurchase>, { status: "ready" }>;

function ProjectionDetails({ result, currency }: { result: ReadyProjection; currency: string }) {
  const { firstMonth, firstOverBudget, firstDeficit, firstReserve } = result;
  const firstPayment = result.payments.find((row) => row.amountCents > 0);
  if (!firstPayment || !firstMonth) return null;
  const lastPayment = result.payments.at(-1);
  const firstHalfGap = firstReserve?.balance?.firstGapCents ?? 0;
  const secondHalfGap = firstReserve?.balance?.secondGapCents ?? 0;
  const differentFinalQuota = result.isMsi && lastPayment?.amountCents !== firstPayment.amountCents;
  const money = (cents: number) => formatCurrency(cents, currency);

  return (
    <>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <span>{result.isMsi ? "Primer pago a meses estimado" : result.card?.cardType === "credit" ? "Pago estimado" : "Salida prevista"}</span>
          <strong className="text-right tabular-nums">{money(firstPayment.amountCents)}</strong>
        </div>
        <p className="text-aux text-muted">{formatDate(firstPayment.date)}</p>
        {result.isMsi && lastPayment ? (
          <p className="text-aux text-muted">
            {result.payments.length} cuotas hasta el {formatDate(lastPayment.date)}.
            {differentFinalQuota ? ` Última cuota: ${money(lastPayment.amountCents)}.` : ""}
          </p>
        ) : null}
      </div>

      <div className="border-t border-border-subtle pt-3">
        <p className="font-semibold">Así quedaría {formatMonth(firstMonth.month)}</p>
        {firstMonth.budget?.limitCents != null ? (
          <p className="mt-1 text-muted">
            {result.card?.bank}: {money(firstMonth.budget.spentCents)} comprometidos
            de un tope de {money(firstMonth.budget.limitCents)}.
            {firstMonth.budget.exceededCents === 0 && firstMonth.budget.availableCents !== null
              ? ` Te quedarían ${money(firstMonth.budget.availableCents)} de tu tope.` : ""}
          </p>
        ) : result.card ? <p className="mt-1 text-muted">Esta tarjeta no tiene un tope mensual configurado.</p> : null}
        <p className="mt-1 text-muted">
          {firstMonth.balance
            ? <>Balance previsto: <strong className="text-body">{money(firstMonth.balance.balanceCents)}</strong>.</>
            : "Configura tus ingresos en Ajustes para estimar el balance."}
        </p>
      </div>

      {result.firstCashProjection?.flow&&<div className="space-y-1 rounded-md bg-surface-inset p-3">
        <p className="font-semibold">Saldo real proyectado · {result.firstCashProjection.half===1?"1ª":"2ª"} quincena de {formatMonth(result.firstCashProjection.month)}</p>
        <p className="text-muted">Después de los pagos conocidos: <strong className="text-body">{money(result.firstCashProjection.flow.closingCents)}</strong></p>
        <p className="text-muted">Saldo mínimo previsto: <strong className="text-body">{money(result.firstCashProjection.flow.minimumCents)}</strong></p>
        {result.firstCashProjection.flow.unknown+result.firstCashProjection.flow.priorUnknown>0&&<p className="text-warning">Faltan importes por confirmar; el saldo podría ser menor.</p>}
      </div>}
      {result.firstCashDeficit?.flow&&<p className="rounded-md bg-danger-bg p-3 text-danger font-semibold">Déficit de efectivo previsto: {money(-result.firstCashDeficit.flow.minimumCents)} en {formatMonth(result.firstCashDeficit.month)}.</p>}
      {firstOverBudget?.budget || firstDeficit?.balance ? (
        <ul className="space-y-1 rounded-md bg-danger-bg p-3 text-aux font-semibold text-danger">
          {firstOverBudget?.budget ? (
            <li>Exceso sobre tu tope: {money(firstOverBudget.budget.exceededCents)} en {formatMonth(firstOverBudget.month)}.</li>
          ) : null}
          {firstDeficit?.balance ? (
            <li>Déficit previsto: {money(-firstDeficit.balance.balanceCents)} en {formatMonth(firstDeficit.month)}.</li>
          ) : null}
        </ul>
      ) : null}
      {firstReserve && firstReserve.month !== firstDeficit?.month ? (
        <p className="text-aux text-muted">
          En {formatMonth(firstReserve.month)}, los ingresos previstos de la
          {firstHalfGap > 0 ? " primera" : " segunda"} quincena quedarían
          { " "}{money(firstHalfGap || secondHalfGap)} por debajo de los compromisos de esa quincena.
        </p>
      ) : null}
      <p className="text-aux text-muted">Estimación con tus datos registrados. No verifica saldo bancario ni crédito disponible. No guarda la compra.</p>
    </>
  );
}
