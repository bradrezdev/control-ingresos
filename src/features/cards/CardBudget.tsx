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
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {budget.limitCents === null ? (
        <p className="text-sm font-semibold text-ink">Sin presupuesto configurado</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-aux text-muted">Disponible del tope</span>
            <strong className="break-words text-lg font-bold tabular-nums text-ink">
              {money(budget.availableCents ?? 0)}
            </strong>
          </div>
          <ProgressTrack
            fill={budget.percent ?? (budget.exceededCents > 0 ? 100 : 0)}
            tone={budget.exceededCents > 0 ? "danger" : (budget.percent ?? 0) >= 80 ? "warning" : "primary"}
            size="sm"
            aria-label="Uso del presupuesto mensual"
          />
        </>
      )}
      <dl className="space-y-1 text-xs text-muted">
        <div className="flex justify-between gap-2">
          <dt>{spendingLabel}</dt>
          <dd className="shrink-0 font-semibold tabular-nums text-ink">{money(budget.spentCents)}</dd>
        </div>
        {budget.limitCents !== null ? (
          <div className="flex justify-between gap-2">
            <dt>Tope mensual</dt>
            <dd className="shrink-0 font-semibold tabular-nums text-ink">{money(budget.limitCents)}</dd>
          </div>
        ) : null}
        {budget.estimatedCents ? (
          <div className="flex justify-between gap-2">
            <dt>Incluye fijos previstos</dt>
            <dd className="shrink-0 font-semibold tabular-nums text-ink">{money(budget.estimatedCents)}</dd>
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
