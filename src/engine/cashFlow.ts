import type { CashFlow, CashFlowEntry, IncomeSchedule } from '@/db/schemas/settings';
import { computeMonthlyPlanning, generateIncomeEvents, isInternal, type PlanningData } from './planning';
import { computeNextDeadline, isoOf, monthOf, normalizeDescription, parseIsoDay } from './wallet';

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
  balanceCents?: number;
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
  for (const event of computeMonthlyPlanning({...data,cashFlow:flow},ref,false).obligations) {
    const card = data.cards.find(c => c.id === event.cardId);
    if (event.credit && card?.cardType === 'credit') {
      const id = `card:${card.id}:${event.date}`;
      const old = cardRows.get(id);
      cardRows.set(id, { id, label:card.bank, date:event.date, amountCents:(old?.amountCents ?? 0)+event.amountCents, kind:'card', source:'estimated', cardId:card.id });
    } else {
      rows.push({ id:`payment:${event.id}:${event.date}`, label:event.description, date:event.date, amountCents:event.amountCents, kind:'payment', source:event.estimated?'estimated':'recorded' });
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
  const actualIncomes = data.transactions.filter(tx => tx.type === 'income' && tx.date.slice(0,7) === month && !isInternal(tx.category) && (!data.currency || tx.currency === data.currency));
  for (const tx of actualIncomes) {
    rows.push({id:`income-tx:${tx.id}`,label:tx.description,date:tx.date,amountCents:tx.amount,kind:'income',source:'recorded'});
  }
  const income = new Map(generateIncomeEvents(schedule,ref).map(e => [e.date,{id:`income:${e.date}`,label:'Ingreso previsto',date:e.date,amountCents:e.amountCents,kind:'income',source:'estimated'} as FlowRow]));
  for (const entry of entries.filter(e => e.kind === 'income' && e.date)) {
    income.set(entry.date!, {id:`income:${entry.date}`,label:entry.label,date:entry.date!,amountCents:entry.amountCents,kind:'income',source:'manual',entry});
  }
  // A recorded income on the scheduled day replaces the projection.
  rows.push(...[...income.values()].filter(row => !actualIncomes.some(tx => tx.date === row.date)));
  for (const entry of entries.filter(e => e.kind === 'payment')) {
    const start = periodBounds(month,entry.half).start;
    const afterSnapshot = flow.snapshot ? followingDay(flow.snapshot.date) : start;
    // Undated expenses reserve their amount on the earliest remaining day.
    const date = entry.date ?? (afterSnapshot.slice(0,7) === month && afterSnapshot > start && afterSnapshot <= periodBounds(month,entry.half).end ? afterSnapshot : start);
    const exactOverride = rows.findIndex(row=>row.kind === 'payment' && row.id === entry.id);
    if (exactOverride >= 0) {
      const original = rows[exactOverride]!;
      // Once a recurring charge is recorded, prefer the actual movement.
      if (original.source === 'recorded') rows[exactOverride] = {...original,entry};
      else rows[exactOverride] = {...original,label:entry.label,date,amountCents:entry.amountCents,source:'manual',entry,undated:!entry.date};
      continue;
    }
    // An override of an automatically generated fixed payment must not
    // become a new expense if the original record was deleted or changed.
    if (entry.id.startsWith('payment:')) continue;
    const existing = rows.findIndex(row => row.kind === 'payment' && !row.entry &&
      row.amountCents === entry.amountCents && normalizeDescription(row.label) === normalizeDescription(entry.label) &&
      (entry.date ? row.date === entry.date : row.date >= start && row.date <= periodBounds(month,entry.half).end));
    if (existing >= 0) {
      const recorded = rows[existing]!;
      rows[existing] = {...recorded,entry};
    } else {
      rows.push({id:entry.id,label:entry.label,date,amountCents:entry.amountCents,kind:'payment',source:'manual',entry,undated:!entry.date});
    }
  }
  return rows;
}

export function computeCashFlow(data: PlanningData, schedule: IncomeSchedule | undefined, flow: CashFlow, month: string, half: Half) {
  const {start,end} = periodBounds(month,half);
  const snapshot = flow.snapshot;
  if (!snapshot || (data.currency && snapshot.currency !== data.currency) || snapshot.date >= end) return null;
  let balance = snapshot.amountCents;
  let opening = balance;
  let minimum = balance;
  let income = 0, payments = 0, unknown = 0, priorUnknown = 0;
  const visible: FlowRow[] = [];
  // Carry the balance across months without re-counting anything before the snapshot.
  for (let m = snapshot.date.slice(0,7); m <= month; m = nextMonth(m)) {
    const rows = monthlyRows(data,schedule,flow,m)
      .filter(row => row.date > snapshot.date && row.date <= end)
      .sort((a,b) => a.date.localeCompare(b.date) || Number(b.kind === 'income') - Number(a.kind === 'income') || Number(!!a.undated)-Number(!!b.undated) || a.label.localeCompare(b.label,'es'));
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
