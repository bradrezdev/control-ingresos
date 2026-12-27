import { transactionsRepo } from "@/db/repositories";
import { useTransactionsStore } from "@/stores/transactionsStore";
import type { Transaction, TransactionInput } from "@/db/schemas/transaction";
import type { TransactionFormValues_Output } from "./TransactionForm";

export interface TransactionSubmitters {
  createTransaction: (values: TransactionFormValues_Output) => Promise<void>;
  updateTransaction: (id: string, values: TransactionFormValues_Output) => Promise<void>;
}

function toTransactionInput(values: TransactionFormValues_Output, currency: string): TransactionInput {
  const shared = {
    amount: values.amount,
    currency,
    description: values.description,
    date: values.date,
    category: values.category,
  };
  const { type, paymentMethod, cardId, msiMonths, msiStartDate } = values;

  if (type === "income") {
    if (paymentMethod !== "cash" && paymentMethod !== "transfer") {
      throw new Error("Elige efectivo o transferencia para el ingreso");
    }
    return { ...shared, type, paymentMethod, incomeOccurrence:values.incomeOccurrence };
  }

  if (type === "expense") {
    return {
      ...shared, type, paymentMethod,
      cardId: paymentMethod === "credit" || paymentMethod === "debit" ? cardId : undefined,
    };
  }

  if (paymentMethod !== "credit" || !cardId || !msiMonths || !msiStartDate) {
    throw new Error("Revisa la tarjeta, el plazo y la primera cuota");
  }
  return { ...shared, type, paymentMethod, cardId, msiMonths, msiStartDate };
}

/** One mapping for the new transaction route and the Movimientos edit sheet. */
export function useTransactionSubmit(currency: string): TransactionSubmitters {
  const update = useTransactionsStore((s) => s.update);

  async function createTransaction(values: TransactionFormValues_Output): Promise<void> {
    await transactionsRepo.create(toTransactionInput(values, currency));
  }

  async function updateTransaction(id: string, values: TransactionFormValues_Output): Promise<void> {
    const patch: Partial<Transaction> = { ...toTransactionInput(values, currency) };
    // A settings currency change must not silently re-denominate an older row.
    delete patch.currency;
    await update(id, patch);
  }

  return { createTransaction, updateTransaction };
}
