import { ArrowUpRight, CreditCard } from "lucide-react";
import { Link } from "react-router";
import { Amount, PaperCard, ProgressTrack, SectionHeading } from "@/components/ui/design";
import { CategoryAvatar } from "@/components/ui/design/CategoryAvatar";
import { CardBudget } from "@/features/cards/CardBudget";
import { CardCarousel } from "@/features/cards/CardCarousel";
import { CardDates } from "@/features/cards/CardDates";
import { finishFor } from "@/lib/cards/skin";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/money/format";
import type { DashboardSummary } from "../types";

const surface = "min-w-0 border border-border-subtle p-4 sm:p-5";
const accentLink = "inline-flex min-h-11 items-center gap-1 text-aux font-semibold text-primary hover:underline focus-visible:outline-2";

export function CardBudgetsSection({ summary }: { summary: DashboardSummary }) {
  const items = summary.activeCards.map(({ card, budget, cutDate, paymentDate }) => {
    const noBudget = budget.limitCents === null;
    const credit = card.cardType === "credit";
    const finish = finishFor(card);
    return {
      id: card.id,
      content: (
        <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-elevated">
          <div
            className="flex min-w-0 items-center gap-2.5 px-4 py-3 sm:px-5"
            style={{ backgroundColor: finish.bg, color: finish.ink }}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-current/10">
              <CreditCard className="size-[17px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-sm font-extrabold leading-tight tracking-tight" style={{ color: finish.brand }}>
                {card.bank}
              </h3>
              <p className="text-xs" style={{ color: finish.muted }}>{credit ? "Crédito" : "Débito"}</p>
            </div>
            {!noBudget ? (
              <Link
                className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-current/10 focus-visible:outline-2"
                to={`/cards?sheet=card&id=${encodeURIComponent(card.id)}`}
                aria-label={`Ver detalles de ${card.bank}`}
              >
                <ArrowUpRight className="size-[18px]" aria-hidden />
              </Link>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3 px-4 pb-3 pt-4 sm:px-5">
            <CardBudget budget={budget} currency={summary.currency} spendingLabel={credit ? budget.confirmed?"Pago confirmado":"Registrado en el ciclo" : "Gastado"} />
            {noBudget ? (
              <Link className={accentLink} to={`/cards?sheet=edit&id=${encodeURIComponent(card.id)}`} aria-label={`Configurar presupuesto de ${card.bank}`}>
                Configurar presupuesto
              </Link>
            ) : null}
            {cutDate && paymentDate ? (
              <div className="mt-auto border-t border-border-subtle pt-2.5">
                <CardDates cut={cutDate} due={paymentDate} short />
                <Link to={`/cards?sheet=reconcile&id=${encodeURIComponent(card.id)}&due=${paymentDate.toISOString().slice(0,10)}`} className={accentLink}>Conciliar saldo</Link>
              </div>
            ) : null}
          </div>
        </article>
      ),
    };
  });

  return (
    <section className="min-w-0">
      <SectionHeading title="Mis tarjetas" />
      <p className="mb-2 mt-1 text-aux text-muted">{summary.selectedMonth === "current" ? "Próximo vencimiento de cada tarjeta" : "Vencimiento siguiente de cada tarjeta"}</p>
      {items.length > 0 ? (
        <CardCarousel label="Presupuestos de tarjetas" variant="preview" items={items} />
      ) : (
        <PaperCard className={surface}>
          <p className="text-aux text-muted">Aún no tienes tarjetas registradas.</p>
          <Link to="/cards?sheet=new" className={accentLink}>Agregar tarjeta</Link>
        </PaperCard>
      )}
    </section>
  );
}

export function FortnightSection({ summary }: { summary: DashboardSummary }) {
  const { payments, monthLabel, currency, lastDay } = summary;
  const halves = [
    { name: "Primera quincena", period: "1 al 15", cents: payments.firstCents },
    { name: "Segunda quincena", period: `16 al ${lastDay}`, cents: payments.secondCents },
  ];
  return (
    <PaperCard className={surface}>
      <SectionHeading title="Pagos por quincena" />
      <p className="mb-3 mt-1 text-aux text-muted">{monthLabel} · Tarjetas de crédito y pagos fijos</p>
      <dl className="grid grid-cols-2 gap-2.5">
        {halves.map(({ name, period, cents }, index) => (
          <div className={cn(
            "min-w-0 rounded-md border border-border-subtle px-2.5 py-3 sm:px-3",
            index === 0 ? "bg-surface-inset" : "bg-surface",
          )} key={name}>
            <dt className="text-xs font-semibold leading-tight text-ink">{name}</dt>
            <dd className="mt-1.5 break-all text-[clamp(1.1rem,4.3vw,1.5rem)] font-extrabold leading-tight tracking-tight tabular-nums text-primary">
              {formatCurrency(cents, currency)}
            </dd>
            <dd className="mt-1 text-xs text-muted">{period}</dd>
          </div>
        ))}
        <div className="col-span-2 mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 px-0.5 pt-1">
          <dt className="text-aux text-muted">Total estimado del mes</dt>
          <dd className="break-all text-sm font-bold tabular-nums text-ink">{formatCurrency(payments.totalCents, currency)}</dd>
        </div>
      </dl>
      {payments.pendingAmounts ? <p className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-aux text-warning">Faltan {payments.pendingAmounts} importes por confirmar; no están incluidos en el total.</p>:null}
    </PaperCard>
  );
}

export function ProjectedBalanceSection({ summary }: { summary: DashboardSummary }) {
  const { balance, monthLabel, currency } = summary;
  if (!balance) {
    return (
      <PaperCard className={surface}>
        <SectionHeading title="Balance previsto" />
        <p className="mt-1 text-aux text-muted">Compara tus cobros habituales con tus compromisos del mes.</p>
        <Link to="/settings#ingresos-y-moneda" className={accentLink}>Configurar ingresos <ArrowUpRight className="size-4" aria-hidden /></Link>
      </PaperCard>
    );
  }
  const healthy = balance.balanceCents >= 0;
  const roundedPercent = balance.committedPercent === null
    ? null
    : new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 }).format(balance.committedPercent);
  return (
    <PaperCard className={cn(surface, "bg-surface-elevated")}>
      <SectionHeading title="Balance previsto" />
      <p className="mt-1 text-aux text-muted">{monthLabel}</p>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <Amount
          cents={balance.balanceCents}
          currency={currency}
          {...(balance.balanceCents > 0 ? { prefix: "+" as const } : {})}
          className={cn(
            "break-all text-[clamp(1.9rem,7vw,2.6rem)] font-extrabold leading-none tracking-tight",
            healthy ? "text-ink" : "text-danger",
          )}
        />
        <span className={cn(
          "rounded-pill px-2 py-1 text-xs font-bold",
          healthy && (balance.committedPercent ?? 0) < 90 ? "bg-positive-bg text-positive" : "bg-warning-bg text-warning",
        )}>
          {balance.status}
        </span>
      </div>
      <dl className="mt-4 space-y-1.5 border-t border-border-subtle pt-3 text-aux">
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-muted">Ingresos registrados y previstos</dt>
          <dd className="break-all font-semibold tabular-nums">{formatCurrency(balance.incomeCents, currency)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-muted">Compromisos conocidos</dt>
          <dd className="break-all font-semibold tabular-nums">{formatCurrency(balance.obligationsCents, currency)}</dd>
        </div>
      </dl>
      {balance.committedPercent !== null ? (
        <div className="mt-3">
          <ProgressTrack
            size="sm"
            fill={balance.committedPercent}
            tone={!healthy ? "danger" : balance.committedPercent >= 90 ? "warning" : "primary"}
            aria-label="Ingresos comprometidos"
            aria-valuetext={`${roundedPercent}%`}
          />
          <p className="mt-1.5 text-xs text-muted">{roundedPercent}% de tus ingresos comprometidos</p>
        </div>
      ) : null}
      {([["primera", balance.firstGapCents], ["segunda", balance.secondGapCents]] as const).map(([half, gap]) =>
        gap > 0 ? <p key={half} className="mt-2 rounded-md bg-warning-bg px-2.5 py-1.5 text-aux font-semibold text-warning">Reserva {formatCurrency(gap, currency)} de otros cobros para la {half} quincena.</p> : null,
      )}
      {!summary.hasIncomeSchedule && <Link to="/settings#ingresos-y-moneda" className={accentLink}>Configurar ingresos <ArrowUpRight className="size-4" aria-hidden /></Link>}
      <p className="mt-3 text-xs text-muted">Es una previsión de los importes conocidos, no tu saldo bancario.</p>
    </PaperCard>
  );
}

export function CategoryAveragesSection({ summary }: { summary: DashboardSummary }) {
  const { months, rows } = summary.categoryAverages;
  return (
    <PaperCard className={surface}>
      <SectionHeading title="Gasto promedio por categoría" />
      <p className="mt-1 text-aux text-muted">
        {months === 0
          ? "Aún no hay un mes completo de historial."
          : months === 1 ? "Último mes completo" : `Últimos ${months} meses completos`}
      </p>
      {months > 0 && rows.length === 0 ? <p className="mt-2 text-aux text-muted">No hay gastos registrados en ese periodo.</p> : null}
      {rows.length > 0 ? (
        <ul aria-label="Categorías de gasto" tabIndex={rows.length > 4 ? 0 : undefined} className="mt-3 max-h-52 overflow-y-auto rounded-md bg-surface-inset px-2.5 focus-visible:outline-2">
          {rows.map(({ category, averageCents }) => (
            <li key={category} className="flex h-13 items-center gap-2 border-b border-border-subtle last:border-0">
              <CategoryAvatar category={category} className="size-8" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={category}>{category}</span>
              <span className="max-w-[50%] break-all text-right text-sm font-bold leading-tight tabular-nums">{formatCurrency(averageCents, summary.currency)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length > 4 ? <p className="mt-2 text-xs text-muted">Desliza para consultar más categorías</p> : null}
    </PaperCard>
  );
}
