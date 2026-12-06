import { ProgressTrack } from "@/components/ui/design";
import type { CardBudgetResult } from "@/engine/planning";
import { formatCurrency } from "@/lib/money/format";

interface CardBudgetProps {
  budget: CardBudgetResult;
  currency: string;
  spendingLabel?: string;
}

export function CardBudget({
  budget,
  currency,
  spendingLabel = "Gasto del mes",
}: CardBudgetProps): React.JSX.Element {
  const money = (cents: number) => formatCurrency(cents, currency);
  const usedPercent = budget.percent === null ? null : new Intl.NumberFormat("es-MX", {
    maximumFractionDigits: 1,
  }).format(budget.percent);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {budget.limitCents === null ? (
        <p className="text-sm font-semibold text-ink">Sin presupuesto configurado</p>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-aux text-muted">Disponible para gastar</span>
            <strong className="break-words text-[clamp(1.6rem,6vw,2.15rem)] font-extrabold leading-none tracking-tight tabular-nums text-ink">
              {money(budget.availableCents ?? 0)}
            </strong>
          </div>
          <ProgressTrack
            fill={budget.percent ?? (budget.exceededCents > 0 ? 100 : 0)}
            tone={budget.exceededCents > 0 ? "danger" : (budget.percent ?? 0) >= 80 ? "warning" : "primary"}
            size="sm"
            className="mt-1.5"
            aria-label="Uso del presupuesto mensual"
            {...(usedPercent !== null ? { "aria-valuetext": `${usedPercent}% utilizado` } : {})}
          />
        </>
      )}
      <dl className="space-y-1 text-xs text-muted">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <dt>{spendingLabel}</dt>
          <dd className="break-all text-right font-semibold tabular-nums text-ink">
            {money(budget.spentCents)}{usedPercent !== null ? <span className="ml-1 text-muted">· {usedPercent}%</span> : null}
          </dd>
        </div>
        {budget.limitCents !== null ? (
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
            <dt>Tope mensual</dt>
            <dd className="break-all font-semibold tabular-nums text-ink">{money(budget.limitCents)}</dd>
          </div>
        ) : null}
        {budget.estimatedCents ? (
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
            <dt>Incluye fijos previstos</dt>
            <dd className="break-all font-semibold tabular-nums text-ink">{money(budget.estimatedCents)}</dd>
          </div>
        ) : null}
      </dl>
      {budget.exceededCents > 0 ? (
        <p className="text-xs font-semibold text-danger">
          Tope rebasado por {money(budget.exceededCents)}
        </p>
      ) : budget.limitCents !== null && budget.limitCents > 0 && budget.availableCents === 0 ? (
        <p className="text-xs font-semibold text-warning">Tope alcanzado</p>
      ) : (budget.percent ?? 0) >= 80 ? (
        <p className="text-xs font-semibold text-warning">Cerca del tope</p>
      ) : null}
    </div>
  );
}
