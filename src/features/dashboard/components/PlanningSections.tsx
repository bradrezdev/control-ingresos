import { Link } from "react-router";
import { PaperCard, SectionHeading } from "@/components/ui/design";
import { CategoryAvatar } from "@/components/ui/design/CategoryAvatar";
import { CardBudget } from "@/features/cards/CardBudget";
import { CardCarousel } from "@/features/cards/CardCarousel";
import { CardDates } from "@/features/cards/CardDates";
import { formatCurrency } from "@/lib/money/format";
import type { DashboardSummary } from "../types";

const accentLink = "inline-flex min-h-11 items-center text-aux font-semibold text-primary focus-visible:outline-2";

export function CardBudgetsSection({ summary }: { summary: DashboardSummary }) {
  const items = summary.activeCards.map(({card, budget, cutDate, paymentDate}) => ({
    id: card.id,
    content: (
      <article className="h-full min-w-0 rounded-lg border border-border-subtle bg-day px-4 py-3">
        <h3 className="mb-2 break-words font-bold text-ink">{card.bank}</h3>
        <CardBudget budget={budget} currency={summary.currency} spendingLabel={card.cardType === "credit" ? "Comprometido este mes" : "Gasto del mes"} />
        {cutDate && paymentDate && (
          <div className="mt-3 border-t border-border-subtle pt-2">
            <CardDates cut={cutDate} due={paymentDate} />
          </div>
        )}
        <Link
          className={accentLink}
          to={`/cards?sheet=${budget.limitCents === null ? 'edit' : 'card'}&id=${encodeURIComponent(card.id)}`}
          aria-label={budget.limitCents === null ? `Configurar presupuesto de ${card.bank}` : `Ver detalles de ${card.bank}`}
        >
          {budget.limitCents === null ? "Configurar presupuesto" : "Ver detalles"}
        </Link>
      </article>
    ),
  }));

  return (
    <PaperCard className="min-w-0 p-5">
      <SectionHeading title="Mis tarjetas" />
      <p className="mb-3 mt-1 text-aux text-muted">Presupuesto personal · {summary.monthLabel}</p>
      {items.length > 0 ? (
        <CardCarousel label="Presupuestos de tarjetas" variant="preview" items={items} />
      ) : (
        <>
          <p className="text-aux text-muted">Aún no tienes tarjetas registradas.</p>
          <Link to="/cards?sheet=new" className={accentLink}>Agregar tarjeta</Link>
        </>
      )}
    </PaperCard>
  );
}

export function FortnightSection({ summary }: { summary: DashboardSummary }) {
  const {payments, monthLabel, currency, lastDay} = summary;
  return (
    <PaperCard className="p-5">
      <SectionHeading title="Pagos por quincena" />
      <p className="mb-3 mt-1 text-aux text-muted">{monthLabel} · Pagos estimados de tarjetas de crédito</p>
      <dl className="grid grid-cols-2 gap-2">
        {[
          ["Primera quincena", "1 al 15", payments.firstCents],
          ["Segunda quincena", `16 al ${lastDay}`, payments.secondCents],
        ].map(([name, period, value]) => (
          <div className="min-w-0 rounded-lg bg-day px-3 py-2" key={name}>
            <dt className="text-sm font-semibold text-ink">{name}</dt>
            <dd className="mt-1 break-words text-base font-bold tabular-nums text-primary">{formatCurrency(Number(value),currency)}</dd>
            <dd className="text-xs text-muted">{period}</dd>
          </div>
        ))}
        <div className="col-span-2 mt-1 flex flex-wrap justify-between gap-x-3 border-t border-border-subtle pt-2">
          <dt className="text-aux text-muted">Total previsto</dt>
          <dd className="text-sm font-bold tabular-nums">{formatCurrency(payments.totalCents,currency)}</dd>
        </div>
      </dl>
    </PaperCard>
  );
}

export function ProjectedBalanceSection({ summary }: { summary: DashboardSummary }) {
  const {balance, monthLabel, currency} = summary;
  return (
    <PaperCard className="p-5">
      <SectionHeading title="Balance previsto" />
      {!balance ? (
        <>
          <p className="mt-1 text-aux text-muted">Compara tus cobros habituales con tus compromisos del mes.</p>
          <Link to="/settings" className={accentLink}>Configurar ingresos</Link>
        </>
      ) : (
        <>
          <p className="mt-1 text-aux text-muted">{monthLabel} · {balance.status}</p>
          <p className={`mt-1 break-words text-2xl font-bold tabular-nums ${balance.balanceCents < 0 ? "text-danger" : "text-ink"}`}>
            {formatCurrency(balance.balanceCents,currency)}
          </p>
          <dl className="mt-3 space-y-1 text-aux">
            <div className="flex flex-wrap justify-between gap-x-3"><dt>Ingresos previstos</dt><dd className="font-semibold">{formatCurrency(balance.incomeCents,currency)}</dd></div>
            <div className="flex flex-wrap justify-between gap-x-3"><dt>Compromisos conocidos</dt><dd className="font-semibold">{formatCurrency(balance.obligationsCents,currency)}</dd></div>
          </dl>
          {balance.committedPercent !== null && (
            <p className="mt-2 text-aux text-muted">{new Intl.NumberFormat("es-MX",{maximumFractionDigits:1}).format(balance.committedPercent)}% de tus ingresos comprometidos</p>
          )}
          {([["primera", balance.firstGapCents], ["segunda", balance.secondGapCents]] as const).map(([half, gap]) =>
            gap > 0 ? <p key={half} className="mt-2 text-aux font-semibold text-warning">Reserva {formatCurrency(gap,currency)} de otros cobros para la {half} quincena.</p> : null,
          )}
          <p className="mt-2 text-xs text-muted">Es una previsión, no tu saldo bancario.</p>
        </>
      )}
    </PaperCard>
  );
}

export function CategoryAveragesSection({ summary }: { summary: DashboardSummary }) {
  const {months, rows} = summary.categoryAverages;
  return (
    <PaperCard className="p-5">
      <SectionHeading title="Gasto promedio por categoría" />
      {months > 0 ? (
        <p className="mt-1 text-aux text-muted">{months === 1 ? "Último mes completo" : `Últimos ${months} meses completos`}</p>
      ) : (
        <p className="mt-1 text-aux text-muted">Aún no hay un mes completo de historial.</p>
      )}
      {months > 0 && rows.length === 0 ? <p className="mt-2 text-aux text-muted">No hay gastos registrados en ese periodo.</p> : null}
      {rows.length > 0 && (
        <ul aria-label="Categorías de gasto" tabIndex={rows.length > 4 ? 0 : undefined} className="mt-2 max-h-48 overflow-y-auto focus-visible:outline-2">
          {rows.map(({category, averageCents}) => (
            <li key={category} className="flex h-12 items-center gap-2 border-b border-border-subtle last:border-0">
              <CategoryAvatar category={category} className="size-7" />
              <span className="min-w-0 flex-1 truncate text-sm" title={category}>{category}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums">{formatCurrency(averageCents,summary.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </PaperCard>
  );
}
