import { z } from "zod";
import type { IncomeSchedule, Transaction } from "@/db/schemas";
import { computeMonthlyPlanning, computeProjectedBalance, isInternal, type PlanningData } from "./planning";
import { computeMsiInstallments, installmentDueDate, isoOf, monthOf, parseIsoDay, purchaseDueDate } from "./wallet";
import { MSI_TERMS } from "./msi";

export interface PurchaseDraft {
  type: Transaction["type"];
  amount: number;
  date: string;
  paymentMethod: Transaction["paymentMethod"];
  cardId?: string | undefined;
  msiMonths?: number | undefined;
  msiStartDate?: string | undefined;
  category?: string | undefined;
  description?: string | undefined;
}

const dateSchema = z.iso.date();

export function simulatePurchase(data: PlanningData, draft: PurchaseDraft, income?: IncomeSchedule) {
  if (draft.type === "income" || isInternal(draft.category)) return { status: "internal" } as const;
  if (!Number.isSafeInteger(draft.amount) || draft.amount <= 0) {
    return { status: "incomplete", hint: "Ingresa un monto válido para simular." } as const;
  }
  if (!dateSchema.safeParse(draft.date).success) {
    return { status: "incomplete", hint: "Elige la fecha de la compra." } as const;
  }
  const card = draft.paymentMethod === "credit" || draft.paymentMethod === "debit"
    ? data.cards.find((item) => item.id === draft.cardId && item.cardType === draft.paymentMethod)
    : undefined;
  const isMsi = draft.type === "expense_msi";
  if ((isMsi || draft.paymentMethod === "credit") && card?.cardType !== "credit") {
    return { status: "incomplete", hint: "Elige una tarjeta de crédito." } as const;
  }
  if (card?.cardType === "credit" && (card.cutDay === undefined || (card.paymentDay === undefined && card.daysToPayAfterCut === undefined))) {
    return { status: "incomplete", hint: "Configura las fechas de corte y pago de esa tarjeta." } as const;
  }
  if (draft.paymentMethod === "debit" && !card) {
    return { status: "incomplete", hint: "Elige una tarjeta de débito." } as const;
  }
  const shared = {
    id: "purchase-preview",
    amount: draft.amount,
    currency: data.currency ?? "MXN",
    date: draft.date,
    description: draft.description?.trim() ?? "",
    category: draft.category?.trim() || undefined,
  };
  let candidate: Extract<Transaction, { type: "expense" | "expense_msi" }>;
  let payments: { date: string; amountCents: number }[];
  if (isMsi && card) {
    const months = draft.msiMonths;
    const firstDate = draft.msiStartDate;
    if (!months || !MSI_TERMS.includes(months)) {
      return { status: "incomplete", hint: "Elige el plazo de la compra a meses." } as const;
    }
    if (!firstDate || !dateSchema.safeParse(firstDate).success) {
      return { status: "incomplete", hint: "Elige una fecha válida para la primera cuota." } as const;
    }
    candidate = { ...shared, type: "expense_msi", cardId: card.id, paymentMethod: "credit", msiMonths: months, msiStartDate: firstDate };
    payments = computeMsiInstallments(candidate).map((installment) => ({
      date: isoOf(installmentDueDate(card, installment.date)),
      amountCents: installment.cents,
    }));
  } else {
    candidate = { ...shared, type: "expense", paymentMethod: draft.paymentMethod, cardId: card?.id };
    payments = [{
      date: card?.cardType === "credit" ? isoOf(purchaseDueDate(card, parseIsoDay(draft.date))) : draft.date,
      amountCents: draft.amount,
    }];
  }
  const scenario = { ...data, transactions: [...data.transactions, candidate] };
  const affectedMonths = [...new Set(payments.filter(row => row.amountCents > 0).map(row => monthOf(parseIsoDay(row.date))))].sort();
  const projections = affectedMonths.map((month) => {
    const date = parseIsoDay(`${month}-01`);
    const planning = computeMonthlyPlanning(scenario, date);
    return {
      month,
      budget: card ? planning.cardBudgets[card.id] ?? null : null,
      balance: computeProjectedBalance(income, planning.obligations, date, data.cashFlow?.snapshot?.currency===data.currency?data.cashFlow:undefined),
    };
  });
  return {
    status: "ready",
    card,
    isMsi,
    payments,
    firstMonth: projections[0],
    firstOverBudget: projections.find(row => (row.budget?.exceededCents ?? 0) > 0),
    firstDeficit: projections.find(row => (row.balance?.balanceCents ?? 0) < 0),
    firstReserve: projections.find(row => (row.balance?.firstGapCents ?? 0) > 0 || (row.balance?.secondGapCents ?? 0) > 0),
  } as const;
}
