import type { Card, FixedPayment, Transaction } from '@/db/schemas';
import type { IncomeSchedule } from '@/db/schemas/settings';
import { isFixedPaymentDueThisMonth } from './fixedPayments';
import {
  computeMsiInstallments, installmentDueDate, daysBetween, isoOf, monthOf,
  normalizeDescription, parseIsoDay, purchaseDueDate,
} from './wallet';

export interface PlanningData {
  cards: Card[];
  transactions: Transaction[];
  fixedPayments: FixedPayment[];
  currency?: string;
}

export interface CardBudgetResult {
  limitCents: number | null;
  spentCents: number;
  availableCents: number | null;
  exceededCents: number;
  percent: number | null;
  estimatedCents?: number;
}

interface Obligation {
  date: string;
  id: string;
  description: string;
  amountCents: number;
  cardId?: string | undefined;
  credit: boolean;
  category?: string | undefined;
  estimated: boolean;
  fixed?: true;
}

const dayMs = 86_400_000;
const shift = (date: Date, days: number) => new Date(+date + days * dayMs);
const monthStart = (date: Date, offset = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));

export const NON_CONSUMPTION_CATEGORIES = ['Pago de tarjeta', 'Transferencia interna'] as const;

const nonConsumption = new Set([
  ...NON_CONSUMPTION_CATEGORIES.map(normal),
  'pago de tarjetas', 'liquidacion de tarjeta', 'transferencia entre cuentas',
]);

function normal(value: string) {
  return normalizeDescription(value).replace(/\s+/g, ' ');
}

export function isInternal(category?: string) {
  return nonConsumption.has(normal(category ?? ''));
}

function fixedKey(payment: {paymentMethod: string; cardId?: string | undefined; amount: number; description: string}, date: string) {
  return JSON.stringify([payment.paymentMethod, payment.cardId ?? null, date, payment.amount, normal(payment.description)]);
}

function obligationsForMonth(data: PlanningData, month: Date, forecasts: boolean): Obligation[] {
  const selected = monthOf(month);
  const cards = new Map(data.cards.map(card => [card.id, card]));
  const rows: Obligation[] = [];
  const recorded = new Map<string, Array<Obligation | undefined>>();
  for (const tx of data.transactions) {
    if (tx.type === 'income' || isInternal(tx.category) || (data.currency && tx.currency !== data.currency)) continue;
    const card = tx.cardId ? cards.get(tx.cardId) : undefined;
    const credit = tx.paymentMethod === 'credit';
    const append = (due: Date, amountCents: number) => {
      if (monthOf(due) !== selected || amountCents === 0) return;
      const row = {date:isoOf(due), id:tx.id, description:tx.description, amountCents, cardId:tx.cardId, credit, category:tx.category, estimated:false};
      rows.push(row);
      return row;
    };
    let direct: Obligation | undefined;
    if (tx.type === 'expense_msi') {
      for (const installment of computeMsiInstallments(tx)) {
        if (monthOf(installment.date) === selected) append(installmentDueDate(card, installment.date), installment.cents);
      }
    } else {
      const date = parseIsoDay(tx.date);
      direct = append(credit && card?.cardType === 'credit' ? purchaseDueDate(card,date) : date, tx.amount);
    }
    if (forecasts) {
      const key = fixedKey(tx, tx.date);
      const matches = recorded.get(key);
      if (matches) matches.push(direct);
      else recorded.set(key, [direct]);
    }
  }
  if (!forecasts) return rows;

  // A 90-day payment window + the next cut (up to a month later) means
  // the original recurring charge can be as far back as four months.
  for (let offset = -4; offset <= 0; offset++) {
    const start = monthStart(month, offset);
    const days = daysBetween(start, monthStart(start, 1));
    for (const payment of data.fixedPayments) {
      if (isInternal(payment.category) || !isFixedPaymentDueThisMonth(payment,start)) continue;
      const day = Math.min(payment.paymentDay, days);
      const date = shift(start,day - 1);
      const iso = isoOf(date);
      const created = parseIsoDay(payment.createdAt.slice(0,10));
      if (monthOf(start) < monthOf(created)) continue;
      const card = payment.cardId ? cards.get(payment.cardId) : undefined;
      const credit = payment.paymentMethod === 'credit';
      const due = credit && card?.cardType === 'credit' ? purchaseDueDate(card,date) : date;
      if (monthOf(due) !== selected) continue;
      const key = fixedKey(payment, iso);
      const matches = recorded.get(key);
      if (matches?.length) {
        // Keep the real movement in the fortnight instead of adding its forecast.
        const existing = matches.shift();
        if (existing) existing.fixed = true;
        continue;
      }
      rows.push({date:isoOf(due),id:payment.id,description:payment.description,amountCents:payment.amount,cardId:payment.cardId,credit,category:payment.category,estimated:true,fixed:true});
    }
  }
  return rows;
}

function firstHalf(date: string) {
  return Number(date.slice(8,10)) <= 15;
}

export function computeMonthlyPlanning(data: PlanningData, refDate: Date) {
  const obligations = obligationsForMonth(data, refDate, true);
  const spentByCard = new Map<string, number>();
  const estimatedByCard = new Map<string, number>();
  let firstCents = 0;
  let secondCents = 0;
  const creditIds = new Set(data.cards.filter(card => card.cardType === "credit").map(card => card.id));
  for (const event of obligations) {
    if (event.cardId && (!event.estimated || creditIds.has(event.cardId))) {
      spentByCard.set(event.cardId, (spentByCard.get(event.cardId) ?? 0) + event.amountCents);
      if (event.estimated) estimatedByCard.set(event.cardId, (estimatedByCard.get(event.cardId) ?? 0) + event.amountCents);
    }
    if (!event.credit && !event.fixed) continue;
    if (firstHalf(event.date)) firstCents += event.amountCents;
    else secondCents += event.amountCents;
  }
  const cardBudgets: Record<string, CardBudgetResult> = Object.fromEntries(data.cards.map(card => {
    const spentCents = spentByCard.get(card.id) ?? 0;
    const limitCents = card.monthlySpendingLimit ?? null;
    return [card.id, {
      spentCents, limitCents, estimatedCents: estimatedByCard.get(card.id) ?? 0,
      availableCents: limitCents === null ? null : Math.max(0, limitCents - spentCents),
      exceededCents: limitCents === null ? 0 : Math.max(0, spentCents - limitCents),
      percent: limitCents !== null && limitCents > 0 ? spentCents / limitCents * 100 : null,
    }];
  }));
  return { cardBudgets, obligations, payments:{firstCents,secondCents,totalCents:firstCents+secondCents} };
}

export function generateIncomeEvents(schedule: IncomeSchedule | undefined, refDate: Date) {
  if (!schedule) return [];
  const first = monthStart(refDate);
  const days = daysBetween(first, monthStart(first,1));
  let payDays: number[];
  if (schedule.frequency === 'weekly') {
    const offset = daysBetween(parseIsoDay(schedule.anchorDate), first);
    const firstPayDay = 1 + ((-offset % 7) + 7) % 7;
    payDays = Array.from({length: Math.floor((days-firstPayDay)/7)+1}, (_,i) => firstPayDay + i*7);
  } else {
    const payDay = (value: number | 'end_of_month') => value === 'end_of_month' ? days : Math.min(value, days);
    payDays = schedule.frequency === 'monthly'
      ? [payDay(schedule.payDay)]
      : [payDay(schedule.firstPayDay), payDay(schedule.secondPayDay)];
  }
  return [...new Set(payDays)].sort((a,b)=>a-b).map(day => ({
    date:isoOf(shift(first,day - 1)),amountCents:schedule.amountCents,
  }));
}

export function computeProjectedBalance(schedule: IncomeSchedule | undefined, obligations: Obligation[], refDate: Date) {
  if (!schedule) return null;
  const incomes = generateIncomeEvents(schedule, refDate);
  const total = (events: {amountCents:number}[]) => events.reduce((sum,e)=>sum+e.amountCents,0);
  const incomeCents = total(incomes);
  const obligationsCents = total(obligations);
  const balanceCents = incomeCents - obligationsCents;
  const committedPercent = incomeCents > 0 ? obligationsCents / incomeCents * 100 : null;
  const gap = (half: boolean) => Math.max(0,
    total(obligations.filter(event=>firstHalf(event.date) === half)) -
    total(incomes.filter(event=>firstHalf(event.date) === half))
  );
  return {
    incomeCents, obligationsCents, balanceCents, committedPercent,
    firstGapCents:gap(true), secondGapCents:gap(false),
    status: balanceCents < 0 ? 'Déficit previsto' : (committedPercent ?? 0) >= 90 ? 'Margen reducido' : 'Margen positivo',
  };
}

export function computeCategoryAverages(data: PlanningData, today: Date) {
  // No explicit recording-start field exists. The oldest recorded
  // movement anchors the available history, including quiet months.
  let earliest = monthOf(today);
  for (const tx of data.transactions) {
    if (data.currency && tx.currency !== data.currency) continue;
    const month = tx.date.slice(0,7);
    if (month < earliest) earliest = month;
  }
  const periods = [3,2,1].map(n=>monthStart(today,-n)).filter(month=>monthOf(month) >= earliest);
  const totals = new Map<string,{category:string;total:number}>();
  for (const month of periods) {
    for (const event of obligationsForMonth(data,month,false)) {
      const category = event.category?.trim() || 'Sin categoría';
      const key = normal(category);
      const row = totals.get(key);
      if (row) row.total += event.amountCents;
      else totals.set(key,{category,total:event.amountCents});
    }
  }
  return {
    months:periods.length,
    rows:[...totals.values()]
      .map(({category,total})=>({category,averageCents:Math.round(total/periods.length)}))
      .sort((a,b)=>b.averageCents-a.averageCents || a.category.localeCompare(b.category,'es')),
  };
}
