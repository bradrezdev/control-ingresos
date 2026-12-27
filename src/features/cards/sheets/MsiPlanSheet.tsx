import type { Card, Transaction } from "@/db/schemas";
import { Sheet } from "@/components/ui/design";
import { Button } from "@/components/ui";
import { computeDueMsiInstallments, isoOf, monthOf } from "@/engine/wallet";
import { formatCurrency } from "@/lib/money/format";
import { formatDate } from "@/lib/date/format";

export function MsiPlanSheet({transaction,card,reference,close,openCard}:{transaction:Extract<Transaction,{type:"expense_msi"}>;card:Card;reference:Date;close:()=>void;openCard:()=>void}) {
  const schedule=computeDueMsiInstallments(transaction,card).map(part=>({...part,due:part.date}));
  const period=monthOf(reference);
  const remaining=schedule.filter(row=>monthOf(row.due)>=period).reduce((sum,row)=>sum+row.cents,0);
  return <Sheet open title={transaction.description} onClose={close} description={`${card.bank} · ${transaction.msiMonths} meses`}>
    <div className="flex flex-col gap-3">
      <div className="rounded-md bg-surface-inset p-4">
        <p className="text-sm text-muted">Compra original</p><p className="text-2xl font-bold">{formatCurrency(transaction.amount,transaction.currency)}</p>
        <p className="mt-3 text-sm text-muted">Saldo programado desde el mes consultado</p><p className="text-xl font-bold">{formatCurrency(remaining,transaction.currency)}</p>
      </div>
      <h3 className="font-semibold">Calendario de cuotas</h3>
      <ul className="divide-y divide-border-subtle">
        {schedule.map(row=><li key={row.n} className="flex items-center justify-between gap-3 py-2">
          <div><p className="font-medium">Cuota {row.n} de {transaction.msiMonths}</p><p className="text-xs text-muted">{formatDate(isoOf(row.due))} · {monthOf(row.due)<period?"Periodo anterior":"Programada"}</p></div>
          <p className="font-semibold tabular-nums">{formatCurrency(row.cents,transaction.currency)}</p>
        </li>)}
      </ul>
      <p className="text-xs text-muted">El calendario es una estimación contractual y no confirma cuáles cuotas fueron pagadas.</p>
      <Button variant="secondary" onClick={openCard}>Ver tarjeta</Button>
    </div>
  </Sheet>;
}
