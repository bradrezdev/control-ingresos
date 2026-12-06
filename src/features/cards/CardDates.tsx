import { formatShortDay, utcDateToLocal } from "@/lib/date/format";

export function CardDates({ cut, due, short = false }: { cut: Date; due: Date; short?: boolean }): React.JSX.Element {
  return (
    <dl className="flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
      <div>
        <dt className="text-aux text-muted">{short ? "Corte" : "Corte del pago"}</dt>
        <dd className="whitespace-nowrap font-bold tabular-nums text-ink">{formatShortDay(utcDateToLocal(cut))}</dd>
      </div>
      <div>
        <dt className="text-aux text-muted">{short ? "Pago" : "Próximo pago"}</dt>
        <dd className="whitespace-nowrap font-bold tabular-nums text-ink">{formatShortDay(utcDateToLocal(due))}</dd>
      </div>
    </dl>
  );
}
