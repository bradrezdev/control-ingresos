import { format, getDaysInMonth, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import type { Card, Transaction } from "@/db/schemas";
import { cardStatements, computeCategoryAverages, computeCreditCycleBudget, computeMonthlyPlanning, computeProjectedBalance } from "@/engine/planning";
import { computeNextDeadline, daysBetween, isoOf, parseIsoDay, referenceDate } from "@/engine/wallet";
import { summarizeMsiByTenure } from "@/engine/msiSummary";
import { addMonths } from "@/lib/date/cycle";
import { toIsoDateString } from "@/lib/date/format";
import type {
  DashboardData,
  DashboardSummary,
  SelectedMonth,
  MsiGroupRow,
  RecentTransactionRow,
} from "./types";

const CATEGORY_PALETTE = [
  { name: "violet", bg: "bg-violet-bg", text: "text-violet" },
  { name: "warning", bg: "bg-warning-bg", text: "text-warning" },
  { name: "rose", bg: "bg-rose-bg", text: "text-rose" },
  { name: "cyan", bg: "bg-cyan-bg", text: "text-cyan" },
  { name: "accent-blue", bg: "bg-accent-blue-bg", text: "text-accent-blue" },
] as const;

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Efectivo",
  debit: "Débito",
  credit: "Crédito",
  transfer: "Transferencia",
};

function capitalize(value: string): string {
  return value.replace(/^\w/, (c) => c.toUpperCase());
}

function isCurrentMonth(date: Date, today: Date): boolean {
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth()
  );
}

function hashCategory(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = value.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

function categoryColors(category?: string) {
  const key = category?.trim().toLowerCase() ?? "";
  const index = key ? hashCategory(key) % CATEGORY_PALETTE.length : 0;
  return CATEGORY_PALETTE[index]!;
}

function accountNameForTransaction(
  tx: Transaction,
  cardById: Map<string, Card>,
): string {
  if ("cardId" in tx && tx.cardId) {
    const card = cardById.get(tx.cardId);
    if (card) return card.bank;
  }
  return PAYMENT_METHOD_LABELS[tx.paymentMethod] ?? tx.paymentMethod;
}

function buildMsiGroups(
  transactions: Transaction[],
  refDate: Date,
  cards:Card[],
): { groups: MsiGroupRow[]; totalDebt: number; activeCount: number } {
  const summary = summarizeMsiByTenure(transactions, refDate,cards);
  const groups = Object.entries(summary)
    .map(([tenure, data]) => ({
      tenure: Number(tenure),
      totalDebt: data.totalDebt,
      activeCount: data.activeCount,
    }))
    .filter((g) => g.activeCount > 0)
    .sort((a, b) => b.tenure - a.tenure);

  const totalDebt = groups.reduce((sum, g) => sum + g.totalDebt, 0);
  const activeCount = groups.reduce((sum, g) => sum + g.activeCount, 0);
  const maxDebt = Math.max(1, ...groups.map((g) => g.totalDebt));

  return {
    groups: groups.map((g) => ({
      tenure: g.tenure,
      totalDebt: g.totalDebt,
      percent: Math.round((g.totalDebt / maxDebt) * 100),
    })),
    totalDebt,
    activeCount,
  };
}

function buildRecentTransactions(
  transactions: Transaction[],
  cards: Card[],
  refDate: Date,
): RecentTransactionRow[] {
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const cutoff = toIsoDateString(refDate);

  return transactions
    .filter((tx) => tx.date <= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map((tx) => {
      const isIncome = tx.type === "income";
      const colors = categoryColors(tx.category);
      return {
        id: tx.id,
        description: tx.description,
        amountCents: isIncome ? tx.amount : -tx.amount,
        sign: isIncome ? ("positive" as const) : ("negative" as const),
        // parseISO reads "YYYY-MM-DD" as LOCAL midnight, so the row date
        // is the stored calendar day (new Date(...) would be UTC midnight
        // and render one day early in negative offsets).
        date: parseISO(tx.date),
        accountName: accountNameForTransaction(tx, cardById),
        category: tx.category,
        categoryInitial: (tx.category ?? tx.description).charAt(0).toUpperCase(),
        categoryColor: colors.bg,
        categoryTextColor: colors.text,
      };
    });
}

export interface ComputeDashboardSummaryOptions {
  today?: Date;
}

export function computeDashboardSummary(
  data: DashboardData,
  selectedMonth: SelectedMonth,
  options: ComputeDashboardSummaryOptions = {},
): DashboardSummary {
  const today = options.today ?? new Date();
  const refDate =
    selectedMonth === "current" ? today : addMonths(today, 1);

  const { transactions, cards, fixedPayments, settings } = data;

  const engineToday = referenceDate(today);
  const engineRef = referenceDate(refDate);
  const dataForPlanning = {cards, transactions, fixedPayments, currency:settings.currency,cashFlow:settings.cashFlow};
  const planning = computeMonthlyPlanning(dataForPlanning, engineRef);
  const activeCards = cards.filter(card => !card.archived&&(!card.currency||card.currency===settings.currency)).sort((a,b) => a.priority - b.priority)
    .map(card => {
      const nextDeadline = card.cardType === "credit" ? computeNextDeadline(card,engineToday) : null;
      const deadline=nextDeadline && selectedMonth==="next"
        ? computeNextDeadline(card,new Date(+nextDeadline.due+86400000)) : nextDeadline;
      return {
        card, budget:deadline?computeCreditCycleBudget(dataForPlanning,card,deadline.due,engineToday):planning.cardBudgets[card.id]!,
        cutDate: deadline?.cut ?? null,
        paymentDate: deadline?.due ?? null,
      };
    });
  const currencyTransactions=transactions.filter(tx=>tx.currency===settings.currency);
  const msi = buildMsiGroups(currencyTransactions, engineRef,cards);
  const recent = buildRecentTransactions(currencyTransactions, cards, refDate);
  const nextRefDate = addMonths(today, 1);
  const currentObligations = selectedMonth === "current"
    ? planning.obligations
    : computeMonthlyPlanning(dataForPlanning, engineToday).obligations;
  const nextObligations = engineToday.getUTCDate() + 5 > getDaysInMonth(today)
    ? selectedMonth === "next"
      ? planning.obligations
      : computeMonthlyPlanning(dataForPlanning, referenceDate(nextRefDate)).obligations
    : [];
  const upcomingObligations = [...currentObligations, ...nextObligations];
  const urgentEvents = [...upcomingObligations];
  for(const entry of cardStatements(dataForPlanning)){
    if(!entry.observedOn&&entry.date&&entry.date<isoOf(engineToday)&&(entry.amountCents??0)>0&&!urgentEvents.some(e=>e.statement?.id===entry.id)){
      urgentEvents.push({id:entry.id,description:entry.label,date:entry.date,chargeDate:entry.date,amountCents:entry.amountCents!,cardId:entry.cardId,credit:true,estimated:false,statement:entry});
    }
  }
  const eligible=cards.filter(c=>c.cardType==="credit"&&(!c.currency||c.currency===settings.currency));

  const firstUrgent = urgentEvents
    .filter(event => event.credit && eligible.some(card=>card.id===event.cardId)&&event.amountCents>0)
    .map(event => ({ ...event, daysUntil:daysBetween(engineToday,parseIsoDay(event.date)) }))
    .filter(event => event.daysUntil <= 5 && (event.daysUntil >=0 || (!!event.statement&&!event.statement.observedOn)))
    .sort((a,b) => a.date.localeCompare(b.date))[0];
  const urgentCard = eligible.find(card=>card.id===firstUrgent?.cardId);
  const urgentPayment = firstUrgent && urgentCard ? {
    bank:urgentCard.bank,
    cardId:urgentCard.id,
    amountCents:urgentEvents
      .filter(event => event.credit && event.cardId === urgentCard.id && event.date === firstUrgent.date)
      .reduce((sum,event) => sum + event.amountCents,0),
    paymentDate:parseIsoDay(firstUrgent.date),
    daysUntil:firstUrgent.daysUntil,
    isOverdue:firstUrgent.daysUntil<0,
  } : null;

  return {
    currency: settings.currency,
    selectedMonth,
    detailedView:settings.detailedView,
    hasIncomeSchedule:!!settings.incomeSchedule,
    monthLabel: capitalize(format(refDate, "MMMM", { locale: es })),
    currentMonthLabel: capitalize(format(today, "MMMM", { locale: es })),
    nextMonthLabel: capitalize(format(nextRefDate, "MMMM", { locale: es })),
    longDate: formatLongDate(today),
    refDate,
    isCurrentMonth: isCurrentMonth(refDate, today),
    lastDay:getDaysInMonth(refDate),
    activeCards,
    payments:planning.payments,
    balance:computeProjectedBalance(settings.incomeSchedule,planning.obligations,engineRef,settings.cashFlow?.snapshot?.currency===settings.currency?settings.cashFlow:undefined,transactions,settings.currency),
    categoryAverages:computeCategoryAverages(dataForPlanning,engineToday),
    urgentPayment,
    msiTotalDebt: msi.totalDebt,
    msiActiveCount: msi.activeCount,
    msiGroups: msi.groups,
    recentTransactions: recent,
  };
}

function formatLongDate(date: Date): string {
  return capitalize(format(date, "EEEE d 'de' MMMM", { locale: es }));
}
