import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CreditCard, ArrowDownLeft, ArrowUpRight, Pencil } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { PaperCard, SegmentedControl, Sheet, SectionHeading } from '@/components/ui/design';
import { useLiveCards } from '@/hooks/useLiveCards';
import { useLiveTransactions } from '@/hooks/useLiveTransactions';
import { useLiveFixedPayments } from '@/hooks/useLiveFixedPayments';
import { useLiveSettings } from '@/hooks/useLiveSettings';
import { settingsRepo } from '@/db/repositories';
import type { Transaction } from "@/db/schemas";
import { CashFlowEntrySchema, type CashFlow, type CashFlowEntry } from '@/db/schemas/settings';
import { computeCashFlow, computePaymentCalendar, periodBounds, type FlowRow, type Half } from '@/engine/cashFlow';
import { referenceDate, isoOf, computeNextDeadline, parseIsoDay } from '@/engine/wallet';
import { formatCurrency } from '@/lib/money/format';
import { parseExactAmount } from '@/lib/money/parseExactAmount';
import { cn } from '@/lib/cn';

import { CardStatementEditor } from "@/features/cards/sheets/CardStatementEditor";

const emptyFlow: CashFlow = {entries:[]};
const currencyValue = (cents: number | null | undefined) => cents == null ? '' : (cents / 100).toFixed(2);
const labelDate = (date: string) => new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
const fieldClass = 'flex flex-col gap-1.5 text-sm font-medium';
type Editor = { type:'snapshot' } | {type:'entry'; entry:CashFlowEntry};

export function CashFlowSection({date}:{date:Date}) {
  const month = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
  const [half,setHalf] = useState<Half>(date.getMonth() === new Date().getMonth() && date.getFullYear() === new Date().getFullYear() && date.getDate() > 15 ? 2 : 1);
  const [editor,setEditor] = useState<Editor|null>(null);
  const close = useCallback(()=>setEditor(null),[]);
  const cards = useLiveCards(), transactions = useLiveTransactions(), fixedPayments = useLiveFixedPayments(), settings = useLiveSettings();
  if (!cards || !transactions || !fixedPayments || !settings) return <p role="status" className="text-sm text-muted">Cargando flujo de efectivo…</p>;
  const flow = settings.cashFlow ?? emptyFlow;
  const currency = settings.currency;
  const money = (cents:number) => formatCurrency(cents,currency);
  const data={cards:cards.filter(card=>!card.currency||card.currency===currency),transactions,fixedPayments,currency};
  const result = computeCashFlow(data,settings.incomeSchedule,flow,month,half);
  const calendar=computePaymentCalendar(data,settings.incomeSchedule,flow,month,half);
  const projectedRows=new Map(result?.rows.map(row=>[row.id,row]));
  // All movements remain consultable even when already included in the
  // bank balance. Only rows after the snapshot affect the forecast.
  const rows=[...calendar.filter(row=>!result?.rows.some(projected=>projected.overdue&&row.entry&&projected.cardId===row.cardId&&projected.entry?.id===row.entry.id)).map(row=>projectedRows.get(row.id)??row),
    ...(result?.rows.filter(row=>row.overdue)??[])].sort((a,b)=>a.date.localeCompare(b.date));
  const bounds = periodBounds(month,half);
  const today = isoOf(referenceDate());
  const snapshotMatches = flow.snapshot?.currency === currency;
  const editRow = (row: FlowRow) => setEditor({type:'entry',entry:row.entry ?? {
    id:row.id,kind:row.kind,label:row.label,amountCents:row.amountCents,month,half,date:row.date,...(row.cardId?{cardId:row.cardId}:{})
  }});
  return <section className="flex min-w-0 flex-col gap-4">
    <SegmentedControl aria-label="Quincena del flujo" value={String(half)} options={[{value:'1',label:'1ª quincena'},{value:'2',label:'2ª quincena'}]} onChange={v=>setHalf(v==='1'?1:2)} />
    <PaperCard className="border border-border-subtle p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-sm text-muted">Saldo real registrado</p>
          <p className="mt-1 break-words text-3xl font-extrabold tracking-tight tabular-nums">{flow.snapshot && snapshotMatches ? money(flow.snapshot.amountCents) : 'Sin registrar'}</p>
          {flow.snapshot && snapshotMatches && <p className="mt-1 text-xs text-muted">Referencia del {labelDate(flow.snapshot.date)}</p>}
        </div>
        <Button variant="secondary" onClick={()=>setEditor({type:'snapshot'})}><Pencil className="size-4" aria-hidden />{flow.snapshot?'Actualizar':'Registrar'}</Button>
      </div>
      <p className="mt-3 text-xs text-muted">Incluye tu dinero disponible en débito, efectivo y cuentas que usas para pagar. No incluyas líneas de crédito.</p>
      {flow.snapshot && !snapshotMatches && <p className="mt-2 text-sm text-warning">La moneda cambió. Registra un saldo en la nueva moneda; los ajustes anteriores no se convierten.</p>}
    </PaperCard>
    {result ? <>
      <PaperCard className="border border-border-subtle p-4 sm:p-5">
        <p className="text-sm text-muted">Saldo proyectado al {labelDate(bounds.end)}</p>
        <p className={cn('mt-1 break-words text-[clamp(2rem,8vw,3rem)] font-extrabold tracking-tight tabular-nums',result.closingCents<0?'text-danger':'text-ink')}>{money(result.closingCents)}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-inset p-3">
          <span className="text-sm font-medium">Saldo mínimo en la quincena</span><span className={cn('font-bold tabular-nums',result.minimumCents<0?'text-danger':'text-ink')}>{money(result.minimumCents)}</span>
        </div>
        <p role="status" className={cn('mt-4 rounded-md p-3 text-sm',result.minimumCents<0?'bg-danger/10 text-danger':result.unknown+result.priorUnknown>0?'bg-warning-bg text-warning':'bg-surface-inset text-muted')}>
          {result.minimumCents<0?'Hay un déficit previsto. Revisa los pagos antes de comprometer más dinero.':result.unknown+result.priorUnknown>0?'Proyección incompleta: faltan importes por confirmar. El saldo podría ser menor.':'Proyección con los ingresos y pagos conocidos; no garantiza que alcancen para otros gastos.'}
        </p>
        <BalanceTrend opening={result.openingCents} rows={result.rows} />
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-muted">Saldo de partida</dt><dd className="font-semibold tabular-nums">{money(result.openingCents)}</dd></div>
          <div><dt className="text-muted">Ingresos previstos</dt><dd className="font-semibold text-positive tabular-nums">+{money(result.incomeCents)}</dd></div>
          <div><dt className="text-muted">Pagos conocidos</dt><dd className="font-semibold tabular-nums">{money(result.paymentsCents)}</dd></div>
          <div><dt className="text-muted">Importes pendientes</dt><dd className="font-semibold">{result.unknown + result.priorUnknown}</dd></div>
        </dl>

      </PaperCard>
    </>:<PaperCard className="border border-border-subtle p-4"><p className="text-sm text-muted">{!flow.snapshot || !snapshotMatches?'Registra tu saldo real para ver cuánto dinero te quedará después de los próximos pagos.':'Esta quincena termina antes de la fecha de tu saldo registrado. Selecciona una quincena posterior.'}</p></PaperCard>}
      <SectionHeading title="Calendario de pagos" />
      <p className="text-xs text-muted">Se actualiza automáticamente con tus movimientos, pagos fijos e ingresos recurrentes. Registra gastos e ingresos en Nueva transacción.</p>
      {!settings.incomeSchedule && <Link className="text-sm font-semibold text-primary" to="/settings#ingresos-y-moneda">Configurar ingresos recurrentes</Link>}
      <PaperCard className="overflow-hidden border border-border-subtle">
        {rows.length===0 && <p className="p-4 text-sm text-muted">No hay movimientos previstos para este periodo.</p>}
        <ul className="divide-y divide-border-subtle">
          {rows.map(row=>{
            const editable = row.kind==='card' || (!!row.entry && row.source!=='recorded');
            const Icon = row.kind==='income'?ArrowDownLeft:row.kind==='card'?CreditCard:ArrowUpRight;
            return <li key={row.id} className="flex items-center gap-2.5 p-3 sm:px-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-inset text-muted"><Icon className="size-5" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-ink">{row.label}</p>
                <p className="text-xs text-muted">{row.overdue?'Pago vencido · reservado':row.undated?'Sin fecha · reservado':labelDate(row.date)} · {row.amountCents===null?'Importe pendiente':row.source==='estimated'?(row.kind==='card' && row.amountCents===0?'Sin cargos registrados':'Estimado'):row.source==='manual'?'Importe ajustado':'Registrado'}{snapshotMatches && row.balanceCents===undefined && row.date<=flow.snapshot!.date?' · Anterior o incluido en el saldo':''}</p>
                {editable && <button type="button" className="min-h-9 text-xs font-semibold text-primary" onClick={()=>editRow(row)} aria-label={`Ajustar ${row.label}`}>Ajustar</button>}
              </div>
              <div className="max-w-[42%] shrink-0 text-right tabular-nums">
                <p className={cn('break-words text-sm font-semibold',row.kind==='income'?'text-positive':'text-ink')}>{row.amountCents===null?'Pendiente':(row.kind==='income'?'+':'−')+money(row.amountCents)}</p>
                {row.balanceCents!==undefined && <p className="mt-0.5 break-words text-xs text-muted">Saldo conocido {money(row.balanceCents)}</p>}
              </div>
            </li>;
          })}
        </ul>
      </PaperCard>
      <p className="text-xs text-muted">Las compras a crédito cuentan en la fecha de pago, no en la de compra. Los pagos sin fecha se reservan al inicio de la quincena restante. Se supone que los ingresos llegan antes de los pagos del mismo día. Los movimientos anteriores al saldo registrado no se restan otra vez. Los movimientos nuevos del mismo día se consideran posteriores al registro del saldo.</p>
    {editor && (() => {
      const item=editor.type==="entry"?editor.entry:null;
      const card=cards.find(c=>c.id===item?.cardId);
      return item?.kind==="card"&&card&&item.date
        ? <CardStatementEditor card={card} deadline={computeNextDeadline(card,parseIsoDay(item.date))} close={close}/>
        : <FlowEditor editor={editor} flow={flow} currency={currency} today={today} transactions={transactions} close={close}/>;
    })()}
  </section>;
}

function BalanceTrend({opening,rows}:{opening:number;rows:FlowRow[]}) {
  const values = [opening,...rows.filter(row=>row.amountCents!==null).map(row=>row.balanceCents!)];
  const max=Math.max(0,...values), min=Math.min(0,...values), spread=Math.max(1,max-min);
  const y=(value:number)=>8+64*(max-value)/spread;
  const points=values.map((value,index)=>`${5+290*index/Math.max(1,values.length-1)},${y(value)}`).join(' ');
  return <figure className="mt-4">
    <svg viewBox="0 0 300 80" className="h-20 w-full overflow-visible" preserveAspectRatio="none" role="img" aria-label="Evolución del saldo conocido después de cada movimiento">
      <line x1="0" y1={y(0)} x2="300" y2={y(0)} stroke="currentColor" opacity=".25" strokeDasharray="4 4"/>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" className={min<0?'text-danger':'text-primary'}/>
    </svg>
    <figcaption className="flex justify-between text-xs text-muted"><span>Inicio</span><span>Línea punteada: $0</span><span>Fin</span></figcaption>
  </figure>;
}

function FlowEditor({editor,flow,currency,today,transactions,close}:{editor:Editor;flow:CashFlow;currency:string;today:string;transactions:Transaction[];close:()=>void}) {
  const entry = editor.type==='entry'?editor.entry:null;
  const [label,setLabel] = useState(entry?.label ?? '');
  const [amount,setAmount] = useState(currencyValue(entry?entry.amountCents:flow.snapshot?.currency===currency?flow.snapshot.amountCents:undefined));
  const [date,setDate] = useState(entry?entry.date??'':today);
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const currencyChanged = !entry && !!flow.snapshot && flow.snapshot.currency!==currency && flow.entries.length>0;
  const [discardOld,setDiscardOld] = useState(false);
  const existing = entry && flow.entries.some(e=>e.id===entry.id);
  async function save(event:FormEvent) {
    event.preventDefault();
    const cents = editor.type==='snapshot' && amount.startsWith('-') ? (()=>{const n=parseExactAmount(amount.slice(1));return n===undefined?undefined:-n;})() : parseExactAmount(amount);
    if (cents===undefined && (amount.trim()!=='' || !entry || entry.kind!=='payment')) {setError('Ingresa un importe válido.');return;}
    let next:CashFlow;
    if (!entry) {
      if (currencyChanged && !discardOld) {setError('Confirma primero el cambio de moneda.');return;}
      if (!date || date>today) {setError('El saldo debe corresponder a hoy o a una fecha anterior.');return;}
      const includedTransactionIds=transactions.filter(tx=>tx.date===date&&tx.currency===currency&&tx.paymentMethod!=="credit").map(tx=>tx.id);
      next={entries:flow.snapshot && flow.snapshot.currency!==currency?[]:flow.entries,snapshot:{date,amountCents:cents!,currency,includedTransactionIds}};
    } else {
      const {date: _oldDate,...rest}=entry;
      void _oldDate;
      const parsed=CashFlowEntrySchema.safeParse({...rest,label:label.trim(),amountCents:cents??null,...(date?{date}:{})});
      if (!parsed.success) {setError('Revisa el nombre, importe y fecha de la quincena.');return;}
      next={...flow,entries:[...flow.entries.filter(e=>e.id!==entry.id),parsed.data]};
    }
    setSaving(true);
    try {await settingsRepo.update({cashFlow:next});close();}
    catch {setError('No se pudo guardar. Intenta nuevamente.');setSaving(false);}
  }
  async function remove() {
    setSaving(true);
    try {await settingsRepo.update({cashFlow:{...flow,entries:flow.entries.filter(e=>e.id!==entry?.id)}});close();}
    catch {setError('No se pudo quitar el ajuste.');setSaving(false);}
  }
  const bounds=entry?periodBounds(entry.month,entry.half):null;
  return <Sheet open onClose={close} title={entry?entry.kind==='card'?'Confirmar estado de cuenta':entry.kind==='income'?'Ajustar ingreso':entry.id.startsWith('payment:')?'Ajustar pago fijo':'Pago extraordinario':'Actualizar saldo real'} description={entry?.kind==='card'?'Registra el saldo pendiente de pagar de ese estado de cuenta. Reemplaza la estimación; usa 0 si ya lo pagaste.':entry?.kind==='payment'?entry.id.startsWith('payment:')?'Indica el importe que queda pendiente de pagar. Usa 0 si ya lo pagaste.':'Añade solo compromisos que no estén ya registrados en pagos fijos o tarjetas.':!entry?'El saldo incluye los movimientos registrados hasta la fecha indicada. Los nuevos registros del mismo día se tendrán en cuenta después.':'Ajusta el importe previsto para este día.'}>
    <form onSubmit={save} className="flex flex-col gap-4">
      {entry?.kind==='payment' && <label className={fieldClass}>Concepto<Input value={label} onChange={e=>setLabel(e.target.value)} required maxLength={120}/></label>}
      <label className={fieldClass}>{entry?.kind==='payment'?'Importe (opcional si aún no lo sabes)':'Importe'}<Input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" required={entry?.kind!=='payment'}/></label>
      <label className={fieldClass}>{entry?.kind==='payment'?'Fecha de pago (opcional)':entry?'Fecha':'Fecha del saldo'}<Input type="date" value={date} onChange={e=>setDate(e.target.value)} min={bounds?.start} max={bounds?.end??today} required={entry?.kind!=='payment'} disabled={!!entry&&entry.kind!=='payment'}/></label>
      {currencyChanged && <label className="flex gap-2 text-sm text-warning"><input type="checkbox" checked={discardOld} onChange={e=>setDiscardOld(e.target.checked)}/>Eliminar los ajustes de flujo de la moneda anterior (no afecta tus movimientos).</label>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" loading={saving} className="w-full">Guardar</Button>
      {existing && <Button type="button" variant="ghost" disabled={saving} onClick={remove}>{entry.kind==='payment'&&!entry.id.startsWith('payment:')?'Quitar pago extraordinario':'Volver al cálculo automático'}</Button>}
    </form>
  </Sheet>;
}
