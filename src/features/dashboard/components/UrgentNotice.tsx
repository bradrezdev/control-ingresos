import { Clock, ChevronRight } from "lucide-react";
import { NavLink } from "react-router";
import { Amount } from "@/components/ui/design";
import { formatDayAndMonth, utcDateToLocal } from "@/lib/date/format";
import type { CardPaymentRow } from "../types";

export interface UrgentNoticeProps {
  payment: CardPaymentRow;
  currency: string;
}

export function UrgentNotice({ payment, currency }: UrgentNoticeProps): React.JSX.Element {
  const { bank, daysUntil, amountCents, paymentDate } = payment;

  const when =
    payment.isOverdue? `${bank} · pago vencido` : daysUntil === 0
      ? `${bank} vence hoy`
      : daysUntil === 1
        ? `${bank} vence mañana`
        : `${bank} vence en ${daysUntil} días`;

  return (
    <NavLink
      to={`/cards?sheet=payment&id=${payment.cardId}&due=${paymentDate.toISOString().slice(0,10)}`}
      className="flex min-h-14 items-center gap-3 rounded-lg border border-warning/15 bg-warning-bg px-3.5 py-2.5 text-warning transition-colors hover:border-warning/40 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning/12">
        <Clock className="size-[18px]" aria-hidden strokeWidth={2} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-sm font-bold">{when}</span>
        <span className="text-xs opacity-90">
          {formatDayAndMonth(utcDateToLocal(paymentDate))}, <Amount cents={amountCents} currency={currency} />
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0" aria-hidden strokeWidth={2} />
    </NavLink>
  );
}
