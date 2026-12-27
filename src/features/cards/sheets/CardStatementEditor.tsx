import { useState, type FormEvent } from 'react';
import type { Card } from '@/db/schemas';
import type { CashFlowEntry } from '@/db/schemas/settings';
import { useLiveSettings } from '@/hooks/useLiveSettings';
import { settingsRepo, transactionsRepo } from '@/db/repositories';
import { Sheet } from '@/components/ui/design';
import { Button, Input } from '@/components/ui';
import { isoOf, referenceDate, type WalletDeadline } from '@/engine/wallet';
import { formatCurrency } from '@/lib/money/format';
import { parseExactAmount } from '@/lib/money/parseExactAmount';

export function CardStatementEditor({card,deadline,close}:{card:Card;deadline:WalletDeadline;close:()=>void}) {
  const settings=useLiveSettings();
  const date=isoOf(deadline.due);
  if(!settings)return <Sheet open onClose={close} title="Conciliar tarjeta"><p>Cargando…</p></Sheet>;
  const existing=settings.cashFlow?.entries.find(e=>e.kind==='card'&&e.cardId===card.id&&e.date===date&&(e.currency??settings.cashFlow?.snapshot?.currency??settings.currency)===settings.currency);
  return <StatementForm key={date} card={card} deadline={deadline} existing={existing} currency={settings.currency} close={close}/>;
}

function StatementForm({card,deadline,existing,currency,close}:{card:Card;deadline:WalletDeadline;existing:CashFlowEntry|undefined;currency:string;close:()=>void}) {
  const date=isoOf(deadline.due);
  const today=isoOf(referenceDate());
  const cut=isoOf(deadline.cut);
  const open=today<=cut;
  const [amount,setAmount]=useState(existing?.amountCents==null?'':(existing.amountCents/100).toFixed(2));
  const [available,setAvailable]=useState(existing?.creditAvailableCents===undefined?'':(existing.creditAvailableCents/100).toFixed(2));
  const [observation,setObservation]=useState(existing?.observedOn??today);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function persist(remove:boolean,event?:FormEvent){
    event?.preventDefault();
    const amountCents=parseExactAmount(amount);
    const creditAvailableCents=available.trim()?parseExactAmount(available):undefined;
    if(!remove&&(amountCents===undefined||(open&&available.trim()&&creditAvailableCents===undefined)||(open&&(!observation||observation>today||observation>cut)))){
      setError('Revisa los importes y la fecha de consulta.');return;
    }
    setBusy(true);setError('');
    try {
      const latest=await settingsRepo.getOrCreate();
      const flow=latest.cashFlow??{entries:[]};
      const entries=flow.entries.filter(e=>!(e.kind==='card'&&e.cardId===card.id&&e.date===date&&(e.currency??flow.snapshot?.currency??currency)===currency));
      if(!remove){
        const includedTransactionIds=open?(await transactionsRepo.listForCard(card.id)).filter(tx=>tx.date===observation&&tx.currency===currency&&tx.paymentMethod==="credit").map(tx=>tx.id):undefined;
        const entry:CashFlowEntry={id:existing?.id??`card:${card.id}:${date}`,kind:'card',label:card.bank,amountCents:amountCents!,
          month:date.slice(0,7),half:Number(date.slice(8))<=15?1:2,date,cardId:card.id,currency,
          ...(open?{observedOn:observation,includedTransactionIds,...(creditAvailableCents===undefined?{}:{creditAvailableCents})}:{})};
        entries.push(entry);
      }
      await settingsRepo.update({cashFlow:{...flow,entries}});close();
    }catch{setError('No se pudo guardar el saldo. Intenta de nuevo.');setBusy(false);}
  }
  return <Sheet open onClose={close} title={open?`Saldo del ciclo de ${card.bank}`:`Confirmar estado de cuenta de ${card.bank}`} description={`Corte ${cut.split('-').reverse().join('/')} · pago ${date.split('-').reverse().join('/')}`}>
    <form onSubmit={e=>void persist(false,e)} className="flex flex-col gap-4">
      <p className="text-sm text-muted">{open?'Registra el importe ya cargado según tu banco. La app añadirá cargos posteriores a la consulta, incluidos nuevos registros de ese día.':'Indica el importe pendiente del estado de cuenta. Sustituye la estimación del mismo vencimiento; si ya lo pagaste, registra 0.'}</p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">{open?'Gastado en este ciclo':'Importe'}<Input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required placeholder="0.00"/></label>
      {open&&<>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">Fecha de consulta<Input type="date" max={today} value={observation} onChange={e=>setObservation(e.target.value)} required/></label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">Crédito disponible informado (opcional)<Input inputMode="decimal" value={available} onChange={e=>setAvailable(e.target.value)} placeholder="0.00"/></label>
        {card.creditLimit!==undefined&&<p className="text-xs text-muted">Límite de crédito: {formatCurrency(card.creditLimit,currency)}. No es lo mismo que tu presupuesto personal.</p>}
      </>}
      {error&&<p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" loading={busy} className="w-full">Guardar</Button>
      {existing&&<Button type="button" variant="ghost" disabled={busy} onClick={()=>void persist(true)}>Volver al cálculo automático</Button>}
    </form>
  </Sheet>;
}
