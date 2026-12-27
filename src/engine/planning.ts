import type { Card, FixedPayment, Transaction, Income } from '@/db/schemas';
import type { CashFlow, CashFlowEntry, IncomeSchedule } from '@/db/schemas/settings';
import { getMsiInstallmentAmount } from './msi';
import { isFixedPaymentDueThisMonth } from './fixedPayments';
import {
  computeDueMsiInstallments, computeNextDeadline, installmentDueDate, daysBetween, isoOf, monthOf, type WalletPayment,
  normalizeDescription, parseIsoDay, purchaseDueDate,
} from './wallet';

export interface PlanningData {
  cards: Card[];
  transactions: Transaction[];
  fixedPayments: FixedPayment[];
  currency?: string;
  cashFlow?: CashFlow | undefined;
}

export interface CardBudgetResult {
  limitCents: number | null;
  spentCents: number;
  availableCents: number | null;
  exceededCents: number;
  percent: number | null;
  estimatedCents?: number;
  projectedCents?: number;
  confirmed?: boolean;
  observedOn?: string;
  creditAvailableCents?: number;
  creditObservedOn?: string;
}

export interface Obligation {
  date: string;
  chargeDate: string;
  id: string;
  description: string;
  amountCents: number;
  cardId?: string | undefined;
  credit: boolean;
  category?: string | undefined;
  estimated: boolean;
  fixed?: true;
  statement?: CashFlowEntry;
  manualPayment?: CashFlowEntry;
  installment?: {n:number;of:number};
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
  return JSON.stringify([payment.paymentMethod, payment.cardId ?? null, date, normal(payment.description)]);
}

function obligationsForMonth(data: PlanningData, month: Date, forecasts: boolean): Obligation[] {
  const selected = monthOf(month);
  const cards = new Map(data.cards.map(card => [card.id, card]));
  const rows: Obligation[] = [];
  const recorded = new Map<string, Array<{amount:number;obligation:Obligation|undefined}>>();
  for (const tx of data.transactions) {
    if (tx.type === 'income' || isInternal(tx.category) || (data.currency && tx.currency !== data.currency)) continue;
    const card = tx.cardId ? cards.get(tx.cardId) : undefined;
    const credit = tx.paymentMethod === 'credit';
    const append = (due: Date, amountCents: number, installment?:{n:number;of:number}) => {
      if (monthOf(due) !== selected || amountCents === 0) return;
      const row = {date:isoOf(due), chargeDate:tx.date, id:tx.id, description:tx.description, amountCents, cardId:tx.cardId, credit, category:tx.category, estimated:false,...(installment?{installment}:{})};
      rows.push(row);
      return row;
    };
    let direct: Obligation | undefined;
    if (tx.type === 'expense_msi') {
      for (const installment of computeDueMsiInstallments(tx,card)) {
        if (monthOf(installment.date) === selected) append(installment.date, installment.cents,{n:installment.n,of:tx.msiMonths});
      }
    } else {
      const date = parseIsoDay(tx.date);
      direct = append(credit && card?.cardType === 'credit' ? purchaseDueDate(card,date) : date, tx.amount);
    }
    if (forecasts) {
      const key = fixedKey(tx, tx.date);
      const matches = recorded.get(key);
      if (matches) matches.push({amount:tx.amount,obligation:direct});
      else recorded.set(key, [{amount:tx.amount,obligation:direct}]);
    }
  }
  if (!forecasts) return rows;

  // A recurring financed purchase creates a plan on each recurrence.
  // Look back far enough to include all 48 installments plus a legacy
  // 90-day payment offset, while ordinary charges need only four months.
  const longest=Math.max(1,...data.fixedPayments.map(p=>p.msiMonths??1));
  for (let offset = -(4+longest-1); offset <= 0; offset++) {
    const start = monthStart(month, offset);
    const days = daysBetween(start, monthStart(start, 1));
    for (const payment of data.fixedPayments) {
      if ((data.currency&&payment.currency&&payment.currency!==data.currency)||isInternal(payment.category) || !isFixedPaymentDueThisMonth(payment,start)) continue;
      if(offset<-(4+(payment.msiMonths??1)-1))continue;
      const day = Math.min(payment.paymentDay, days);
      const date = shift(start,day - 1);
      const iso = isoOf(date);
      const card = payment.cardId ? cards.get(payment.cardId) : undefined;
      const credit = payment.paymentMethod === 'credit';
      const due = credit && card?.cardType === 'credit' ? purchaseDueDate(card,date) : date;
      const term=credit&&card?.cardType==='credit'?(payment.msiMonths??1):1;
      const selectedInstallments:Array<{date:Date;amount:number;n:number}>=[];
      if(term===1){
        if(monthOf(due)===selected)selectedInstallments.push({date:due,amount:payment.amount,n:1});
      }else{
        for(let n=1;n<=term;n++){
          const startDate=monthStart(due,n-1);
          if(monthOf(startDate)!==selected)continue;
          const dayOfDue=Math.min(due.getUTCDate(),daysBetween(startDate,monthStart(startDate,1)));
          const installmentDate=installmentDueDate(card,shift(startDate,dayOfDue-1));
          selectedInstallments.push({date:installmentDate,amount:getMsiInstallmentAmount(payment.amount,term,n,"spread"),n});
        }
      }
      if(!selectedInstallments.length)continue;
      const key = fixedKey(payment, iso);
      const matches = recorded.get(key);
      if (matches?.length) {
        // Prefer the exact amount. If there is only one recurring rule
        // and one actual with the same name/account/date, the actual
        // amount replaces the forecast (e.g. a variable utility bill).
        let index=matches.findIndex(match=>match.amount===payment.amount);
        if(index<0&&matches.length===1&&data.fixedPayments.filter(candidate=>
          (!data.currency||!candidate.currency||candidate.currency===data.currency)&&
          isFixedPaymentDueThisMonth(candidate,start)&&Math.min(candidate.paymentDay,days)===day&&
          fixedKey(candidate,iso)===key).length===1)index=0;
        if(index>=0){
          const existing=matches.splice(index,1)[0]?.obligation;
          if(existing) existing.fixed=true;
          continue;
        }
      }
      for(const part of selectedInstallments){
        rows.push({date:isoOf(part.date),chargeDate:iso,id:term===1?payment.id:`${payment.id}:${iso}:${part.n}`,description:payment.description,
          amountCents:part.amount,cardId:payment.cardId,credit,category:payment.category,estimated:true,fixed:true,
          ...(term>1?{installment:{n:part.n,of:term}}:{})});
      }
    }
  }
  return rows;
}

/** A statement is keyed by card + due date, regardless of dashboard month. */
export function cardStatements(data: PlanningData) {
  const entries = data.cashFlow?.entries ?? [];
  const keyed = new Map<string,CashFlowEntry>();
  for (const entry of entries) {
    if (entry.kind !== 'card' || !entry.cardId || !entry.date || entry.amountCents === null) continue;
    if (data.currency && (entry.currency ?? data.cashFlow?.snapshot?.currency ?? data.currency) !== data.currency) continue;
    keyed.set(`${entry.cardId}:${entry.date}`,entry);
  }
  return [...keyed.values()];
}

function reconcileObligations(data:PlanningData, ref:Date, rows:Obligation[]) {
  const selected=monthOf(ref);
  const statements=cardStatements(data).filter(e=>e.month===selected);
  const byKey=new Map(statements.map(e=>[`${e.cardId}:${e.date}`,e]));
  const result=rows.filter(row=>{
    if (!row.credit || !row.cardId) return true;
    const entry=byKey.get(`${row.cardId}:${row.date}`);
    // Closed statement wins completely. Open snapshot covers already
    // observed charges only, leaving new purchases and future recurring charges.
    return !entry || (!!entry.observedOn && (row.chargeDate > entry.observedOn || row.id==="purchase-preview" || (row.chargeDate===entry.observedOn && !row.estimated && !!entry.includedTransactionIds && !entry.includedTransactionIds.includes(row.id))));
  });
  for (const entry of statements) {
    if (!data.cards.some(card=>card.id===entry.cardId && card.cardType==='credit')) continue;
    result.push({id:entry.id,description:entry.label,date:entry.date!,chargeDate:entry.observedOn??entry.date!,
      amountCents:entry.amountCents!,cardId:entry.cardId,credit:true,estimated:false,statement:entry});
  }
  return result;
}

export function computeCreditCycleBudget(data:PlanningData,card:Card,due:Date,today:Date):CardBudgetResult {
  const date=isoOf(due), now=isoOf(today);
  const obligations=computeMonthlyPlanning(data,due).obligations.filter(row=>row.credit&&row.cardId===card.id&&row.date===date);
  const statement=obligations.find(row=>row.statement)?.statement;
  const projectedCents=obligations.reduce((sum,row)=>sum+row.amountCents,0);
  const spentCents=obligations.filter(row=>!!row.statement||(!row.estimated && row.chargeDate<=now)).reduce((sum,row)=>sum+row.amountCents,0);
  const limitCents=card.monthlySpendingLimit??null;
  const lastCredit=cardStatements(data).filter(e=>e.cardId===card.id&&e.creditAvailableCents!==undefined&&e.observedOn&&e.observedOn<=now)
    .sort((a,b)=>b.observedOn!.localeCompare(a.observedOn!))[0];
  const result:CardBudgetResult={spentCents, projectedCents, estimatedCents:projectedCents-spentCents,limitCents,
    availableCents:limitCents===null?null:Math.max(0,limitCents-spentCents),
    exceededCents:limitCents===null?0:Math.max(0,spentCents-limitCents),
    percent:limitCents!==null&&limitCents>0?spentCents/limitCents*100:null,
    confirmed:!!statement&&!statement.observedOn,
  };
  if(statement?.observedOn) result.observedOn=statement.observedOn;
  if(lastCredit?.creditAvailableCents!==undefined && lastCredit.observedOn) {
    result.creditAvailableCents=lastCredit.creditAvailableCents;
    result.creditObservedOn=lastCredit.observedOn;
  }
  return result;
}

/** Payment details use the same obligations as the dashboard and cash flow. */
export function computeReconciledPayment(data:PlanningData,card:Card,ref:Date):WalletPayment {
  const deadline=computeNextDeadline(card,ref);
  const rows=computeMonthlyPlanning(data,deadline.due).obligations.filter(row=>row.credit&&row.cardId===card.id&&row.date===isoOf(deadline.due));
  const payment:WalletPayment={card,...deadline,installments:[],purchases:[],fixed:[],totalCents:0};
  for(const row of rows){
    payment.totalCents+=row.amountCents;
    if(row.statement){
      payment.statement={amountCents:row.amountCents,...(row.statement.observedOn?{observedOn:row.statement.observedOn}:{})};
      continue;
    }
    const charge={id:`${row.id}:${row.installment?.n??row.chargeDate}`,description:row.description,date:parseIsoDay(row.chargeDate),cents:row.amountCents,...(row.installment?{installment:row.installment}:{})};
    if(row.estimated)payment.fixed.push(charge);
    else if(row.installment)payment.installments.push(charge);
    else payment.purchases.push(charge);
  }
  return payment;
}

function firstHalf(date: string) {
  return Number(date.slice(8,10)) <= 15;
}

function reconcileManualPayments(data:PlanningData,ref:Date,rows:Obligation[]) {
  const month=monthOf(ref);
  const entries=data.cashFlow?.entries.filter(e=>e.kind==="payment"&&e.month===month&&
    (!data.currency||(e.currency??data.cashFlow?.snapshot?.currency??data.currency)===data.currency))??[];
  for(const entry of entries){
    const start=`${month}-${entry.half===1?"01":"16"}`;
    const snapshot=data.cashFlow?.snapshot;
    const afterSnapshot=snapshot && (!data.currency || snapshot.currency===data.currency)
      ? isoOf(shift(parseIsoDay(snapshot.date),1)):start;
    const date=entry.date??(afterSnapshot.slice(0,7)===month && afterSnapshot>start &&
      (firstHalf(afterSnapshot)?1:2)===entry.half?afterSnapshot:start);
    const exact=rows.findIndex(row=>!row.credit&&`payment:${row.id}:${row.date}`===entry.id);
    if(exact>=0){
      const original=rows[exact]!;
      if(original.estimated) rows[exact]={...original,date,chargeDate:date,amountCents:entry.amountCents??0,description:entry.label,manualPayment:entry,fixed:true};
      continue;
    }
    if(entry.id.startsWith("payment:"))continue;
    const candidates=rows.filter(row=>!row.credit&&!row.manualPayment&&normal(row.description)===normal(entry.label)&&
      (entry.date?row.date===entry.date:(firstHalf(row.date)?1:2)===entry.half));
    // A uniquely matching registered transaction settles an old calendar
    // commitment, including an unknown or changed bill amount. Ambiguous
    // amounts/names remain separate instead of hiding real expenses.
    const exactMatch=candidates.find(row=>!row.estimated&&row.amountCents===entry.amountCents)
      ?? candidates.find(row=>row.amountCents===entry.amountCents);
    const actuals=candidates.filter(row=>!row.estimated);
    const match=exactMatch??(actuals.length===1&&(entry.amountCents===null||!!entry.date)?actuals[0]:undefined);
    if(match){
      const existing=rows.indexOf(match);
      rows[existing]={...match,fixed:true,manualPayment:entry};
      continue;
    }
    rows.push({id:entry.id,date,chargeDate:date,description:entry.label,amountCents:entry.amountCents??0,credit:false,fixed:true,estimated:true,manualPayment:entry});
  }
  return rows;
}

export function computeMonthlyPlanning(data: PlanningData, refDate: Date) {
  const reconciled = reconcileObligations(data,refDate,obligationsForMonth(data, refDate, true));
  const obligations = reconcileManualPayments(data,refDate,reconciled);
  const spentByCard = new Map<string, number>();
  const estimatedByCard = new Map<string, number>();
  let firstCents = 0;
  let secondCents = 0;
  let pendingAmounts = 0;
  const creditIds = new Set(data.cards.filter(card => card.cardType === "credit").map(card => card.id));
  for (const event of obligations) {
    if (event.cardId && (!event.estimated || creditIds.has(event.cardId))) {
      spentByCard.set(event.cardId, (spentByCard.get(event.cardId) ?? 0) + event.amountCents);
      if (event.estimated) estimatedByCard.set(event.cardId, (estimatedByCard.get(event.cardId) ?? 0) + event.amountCents);
    }
    if (!event.credit && !event.fixed) continue;
    if(event.estimated&&event.manualPayment?.amountCents===null)pendingAmounts++;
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
  return { cardBudgets, obligations, payments:{firstCents,secondCents,totalCents:firstCents+secondCents,...(pendingAmounts?{pendingAmounts}:{})} };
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

type IncomeRow={id:string;label:string;date:string;amountCents:number;source:"estimated"|"recorded"|"manual";entry?:CashFlowEntry};

/** The form and the two dashboard views use the same expected occurrences. */
export function plannedIncomeEvents(schedule:IncomeSchedule|undefined,refDate:Date,flow:CashFlow|undefined,currency?:string) {
  const month=monthOf(refDate);
  const planned=new Map<string,IncomeRow>(generateIncomeEvents(schedule,refDate).map(e=>[e.date,{id:`income:${e.date}`,label:"Ingreso previsto",...e,source:"estimated"}]));
  for(const entry of flow?.entries??[]){
    if(entry.kind==="income"&&entry.month===month&&entry.date&&entry.amountCents!==null&&(!currency||(entry.currency??flow?.snapshot?.currency??currency)===currency))
      planned.set(entry.date,{id:`income:${entry.date}`,label:entry.label,date:entry.date,amountCents:entry.amountCents,source:"manual",entry});
  }
  return [...planned.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

const legacyRecurringLabels=new Set(["nomina","sueldo","salario","quincena","ingreso recurrente","pago de nomina"]);

/** Only an explicitly linked deposit settles a forecast. For older backups,
 * recognizable salary labels on the expected date retain their behavior;
 * an unrelated deposit (even on payday or for the same amount) never does.
 * Actual money always stays on its real date, even when paid early or late. */
export function reconcileIncomeEvents(schedule:IncomeSchedule|undefined,refDate:Date,flow:CashFlow|undefined,transactions:Transaction[]=[],currency?:string) {
  const month=monthOf(refDate);
  const recorded=transactions.filter((tx):tx is Income=>tx.type==="income"&&(!currency||tx.currency===currency)&&!isInternal(tx.category));
  const settled=new Set(recorded.flatMap(tx=>{
    if(tx.incomeOccurrence!==undefined)return tx.incomeOccurrence?[tx.incomeOccurrence]:[];
    return [tx.description,tx.category??""].some(label=>legacyRecurringLabels.has(normal(label)))?[tx.date]:[];
  }));
  const rows:IncomeRow[]=recorded.filter(tx=>tx.date.slice(0,7)===month)
    .map(tx=>({id:`income-tx:${tx.id}`,label:tx.description,date:tx.date,amountCents:tx.amount,source:"recorded"}));
  rows.push(...plannedIncomeEvents(schedule,refDate,flow,currency).filter(row=>!settled.has(row.date)));
  return rows;
}

export function computeProjectedBalance(schedule: IncomeSchedule | undefined, obligations: Obligation[], refDate: Date, flow?:CashFlow,transactions?:Transaction[],currency?:string) {
  const incomes=reconcileIncomeEvents(schedule,refDate,flow,transactions,currency);
  if(!schedule&&!incomes.length)return null;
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
