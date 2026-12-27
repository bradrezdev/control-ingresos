import type { CashFlow, CashFlowEntry, IncomeSchedule } from '@/db/schemas/settings';
import { cardStatements, computeMonthlyPlanning, reconcileIncomeEvents, type PlanningData } from './planning';
import { computeNextDeadline, isoOf, monthOf, parseIsoDay } from './wallet';

export type Half = 1 | 2;
export type FlowRow = {
  id: string;
  label: string;
  date: string;
  amountCents: number | null;
  kind: 'payment' | 'card' | 'income';
  source: 'estimated' | 'recorded' | 'manual';
  entry?: CashFlowEntry;
  cardId?: string;
  undated?: boolean;
  overdue?: boolean;
  balanceCents?: number;
  transactionId?: string;
};

export function periodBounds(month: string, half: Half) {
  const start = parseIsoDay(`${month}-01`);
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  return { start: `${month}-${half === 1 ? '01' : '16'}`, end: half === 1 ? `${month}-15` : isoOf(last) };
}

function nextMonth(month: string) {
  const start = parseIsoDay(`${month}-01`);
  return monthOf(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)));
}
const followingDay = (date: string) => isoOf(new Date(+parseIsoDay(date) + 86400000));

function monthlyRows(data: PlanningData, schedule: IncomeSchedule | undefined, flow: CashFlow, month: string): FlowRow[] {
  const ref = parseIsoDay(`${month}-01`);
  const rows: FlowRow[] = [];
  const cardRows = new Map<string, FlowRow>();
  // Every due date is editable, even if no charges were recorded.
  for (const card of data.cards.filter(c => c.cardType === 'credit' && !c.archived)) {
    let deadline = computeNextDeadline(card, ref).due;
    while (monthOf(deadline) === month) {
      const date = isoOf(deadline);
      const id = `card:${card.id}:${date}`;
      cardRows.set(id, { id, label: card.bank, date, amountCents: 0, kind:'card', source:'estimated', cardId:card.id });
      deadline = computeNextDeadline(card, parseIsoDay(followingDay(date))).due;
    }
  }
  for (const event of computeMonthlyPlanning({...data,cashFlow:flow},ref).obligations) {
    const card = data.cards.find(c => c.id === event.cardId);
    if (event.credit && card?.cardType === 'credit') {
      const id = `card:${card.id}:${event.date}`;
      const old = cardRows.get(id);
      cardRows.set(id, { id, label:card.bank, date:event.date, amountCents:(old?.amountCents ?? 0)+event.amountCents, kind:'card', source:'estimated', cardId:card.id });
    } else {
      const entry=event.manualPayment;
      rows.push({ id:entry?.id ?? `payment:${event.id}:${event.date}`, label:event.description, date:event.date,
        amountCents:event.estimated && entry?.amountCents===null?null:event.amountCents, kind:'payment',
        source:event.estimated?(entry?'manual':'estimated'):'recorded',
        ...(entry?{entry,undated:!entry.date&&event.estimated}:{}),
        ...(!event.estimated?{transactionId:event.id}:{}) });
    }
  }
  const entries = flow.entries.filter(e => e.month === month);
  for (const row of cardRows.values()) {
    const entry = entries.find(e=>e.kind==='card'&&e.cardId===row.cardId&&e.date===row.date &&
      (!data.currency || (e.currency??flow.snapshot?.currency??data.currency)===data.currency));
    if (entry) {
      row.entry=entry;
      row.source=entry.observedOn?'estimated':'manual';
    }
  }
  rows.push(...cardRows.values());
  rows.push(...reconcileIncomeEvents(schedule,ref,flow,data.transactions,data.currency).map(row=>({
    ...row,kind:"income" as const,...(row.source==="recorded"?{transactionId:row.id.slice("income-tx:".length)}:{})
  })));
  return rows;
}

const compareRows = (a:FlowRow,b:FlowRow) => a.date.localeCompare(b.date) ||
  Number(b.kind === 'income') - Number(a.kind === 'income') ||
  Number(!!a.undated)-Number(!!b.undated) || a.label.localeCompare(b.label,'es');

/** Complete calendar; a starting cash balance is not required to see movements. */
export function computePaymentCalendar(data:PlanningData,schedule:IncomeSchedule|undefined,flow:CashFlow,month:string,half:Half) {
  const {start,end}=periodBounds(month,half);
  return monthlyRows(data,schedule,flow,month).filter(row=>row.date>=start&&row.date<=end).sort(compareRows);
}

export function computeCashFlow(data: PlanningData, schedule: IncomeSchedule | undefined, flow: CashFlow, month: string, half: Half) {
  const {start,end} = periodBounds(month,half);
  const snapshot = flow.snapshot;
  const newOnSnapshot=(row:FlowRow)=>row.date===snapshot?.date && !!row.transactionId &&
    (row.transactionId==="purchase-preview" || (!!snapshot?.includedTransactionIds && !snapshot.includedTransactionIds.includes(row.transactionId)));
  const hasNewOnSnapshot=snapshot?.date===end && monthlyRows(data,schedule,flow,month).some(newOnSnapshot);
  if (!snapshot || (data.currency && snapshot.currency !== data.currency) || snapshot.date > end || (snapshot.date===end&&!hasNewOnSnapshot)) return null;
  const overdue:FlowRow[]=cardStatements({...data,cashFlow:flow}).filter(e=>!e.observedOn&&e.date!<=snapshot.date&&(e.amountCents??0)>0)
    .map(e=>({id:`overdue:${e.id}`,label:e.label,date:followingDay(snapshot.date),amountCents:e.amountCents,kind:"card" as const,source:"manual" as const,entry:e,cardId:e.cardId!,overdue:true}));

  let balance = snapshot.amountCents;
  let opening = balance;
  let minimum = balance;
  let income = 0, payments = 0, unknown = 0, priorUnknown = 0;
  const visible: FlowRow[] = [];
  // Carry the balance across months without re-counting anything before the snapshot.
  for (let m = snapshot.date.slice(0,7); m <= month; m = nextMonth(m)) {
    const rows = [...monthlyRows(data,schedule,flow,m),...overdue.filter(row=>row.date.slice(0,7)===m)]
      .filter(row => (row.date > snapshot.date || newOnSnapshot(row)) && row.date <= end)
      .sort(compareRows);
    for (const row of rows) {
      if (row.date < start) {
        if (row.amountCents === null) priorUnknown++;
        else balance += row.kind === 'income' ? row.amountCents : -row.amountCents;
        opening = balance;
        minimum = balance;
        continue;
      }
      if (row.amountCents === null) unknown++;
      else if (row.kind === 'income') { income += row.amountCents; balance += row.amountCents; }
      else { payments += row.amountCents; balance -= row.amountCents; }
      minimum = Math.min(minimum,balance);
      visible.push({...row,balanceCents:balance});
    }
  }
  return {openingCents:opening, incomeCents:income, paymentsCents:payments, closingCents:balance, minimumCents:minimum, unknown, priorUnknown, rows:visible};
}
