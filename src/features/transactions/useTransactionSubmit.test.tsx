/**
 * useTransactionSubmit — control-ingresos (T7)
 *
 * The shared persistence path extracted from pages/Transactions.tsx.
 * Both the Movimientos edit sheet and the full-screen Nueva transacción
 * page must go through the same `transactionsRepo.create` /
 * `transactionsStore.update` calls with the same field mapping.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTransactionSubmit } from "./useTransactionSubmit";
import type { TransactionFormValues_Output } from "./TransactionForm";
import { db } from "@/db/database";
import { transactionsRepo } from "@/db/repositories";
import { exportToJSON } from "@/lib/backup/export";

const baseValues: TransactionFormValues_Output = {
  type: "expense",
  amount: 20_000,
  description: "Despensa",
  date: "2026-11-20",
  category: "Comida",
  paymentMethod: "cash",
  cardId: undefined,
  msiMonths: undefined,
  msiStartDate: undefined,
};

describe("useTransactionSubmit", () => {
  beforeEach(async () => {
    await db.cards.clear();
    await db.transactions.clear();
    await db.settings.clear();
  });

  it("createTransaction persists an income row with the given currency", async () => {
    const { result } = renderHook(() => useTransactionSubmit("MXN"));

    await act(async () => {
      await result.current.createTransaction({
        ...baseValues,
        type: "income",
        amount: 50_000,
        description: "Nómina",
        paymentMethod: "transfer",
      });
    });

    const list = await transactionsRepo.list();
    expect(list).toHaveLength(1);
    expect(list[0]!.type).toBe("income");
    expect(list[0]!.amount).toBe(50_000);
    expect(list[0]!.currency).toBe("MXN");
  });

  it("updateTransaction patches an existing row through the store", async () => {
    const created = await transactionsRepo.create({
      type: "expense",
      amount: 10_000,
      currency: "MXN",
      description: "Original",
      date: "2026-11-05",
      category: "Comida",
      paymentMethod: "cash",
    } as Parameters<typeof transactionsRepo.create>[0]);

    const { result } = renderHook(() => useTransactionSubmit("MXN"));
    await act(async () => {
      await result.current.updateTransaction(created.id, {
        ...baseValues,
        description: "Editada",
      });
    });

    const list = await transactionsRepo.list();
    expect(list).toHaveLength(1);
    expect(list[0]!.description).toBe("Editada");
    expect(list[0]!.amount).toBe(20_000);
  });

  it("rejects incomplete installment writes instead of reporting success", async () => {
    const { result } = renderHook(() => useTransactionSubmit("MXN"));
    await expect(result.current.createTransaction({
      ...baseValues,
      type: "expense_msi",
      paymentMethod: "credit",
    })).rejects.toThrow(/tarjeta, el plazo/);
    expect(await transactionsRepo.list()).toHaveLength(0);
  });

  it("relinks an expense to debit, then clears the card when switching to transfer", async () => {
    const creditId = crypto.randomUUID();
    const debitId = crypto.randomUUID();
    const created = await transactionsRepo.create({
      type: "expense", paymentMethod: "credit", cardId: creditId, amount: 1000,
      currency: "USD", date: "2026-11-05", description: "Compra",
    });
    const { result } = renderHook(() => useTransactionSubmit("MXN"));
    await act(async () => {
      await result.current.updateTransaction(created.id, { ...baseValues, cardId: debitId, paymentMethod: "debit" });
    });
    expect(await db.transactions.get(created.id)).toMatchObject({ paymentMethod: "debit", cardId: debitId, currency: "USD" });
    expect(await transactionsRepo.listForCard(creditId)).toHaveLength(0);

    await act(async () => {
      await result.current.updateTransaction(created.id, { ...baseValues, cardId: debitId, paymentMethod: "transfer" });
    });
    expect(await db.transactions.get(created.id)).toMatchObject({ paymentMethod: "transfer", currency: "USD" });
    expect(await db.transactions.get(created.id)).not.toHaveProperty("cardId");
    expect(await transactionsRepo.listForCard(debitId)).toHaveLength(0);
  });

  it("keeps an existing installment rounding rule when edited, then removes MSI fields when converted", async () => {
    const cardId = crypto.randomUUID();
    const original = await transactionsRepo.create({
      type: "expense_msi", amount: 1801, currency: "MXN", description: "Compra",
      date: "2026-11-05", paymentMethod: "credit", cardId,
      msiMonths: 3, msiStartDate: "2026-12-05", msiPlanRule: "spread",
    });
    const { result } = renderHook(() => useTransactionSubmit("MXN"));
    await act(async () => {
      await result.current.updateTransaction(original.id, {
        ...baseValues, type: "expense_msi", cardId, paymentMethod: "credit",
        msiMonths: 6, msiStartDate: "2026-12-15",
      });
    });
    expect(await db.transactions.get(original.id)).toMatchObject({ msiMonths: 6, msiPlanRule: "spread" });
    await act(async () => {
      await result.current.updateTransaction(original.id, { ...baseValues, type: "income", paymentMethod: "cash" });
    });
    const row = await db.transactions.get(original.id);
    expect(row).toMatchObject({ type: "income", paymentMethod: "cash" });
    for (const key of ["msiMonths", "msiStartDate", "msiPlanRule", "cardId"]) {
      expect(row).not.toHaveProperty(key);
    }
  });

  it("persiste el vínculo del ingreso, lo puede cambiar a adicional y conserva el respaldo",async()=>{
  const {result}=renderHook(()=>useTransactionSubmit("MXN"));
  await act(async()=>result.current.createTransaction({...baseValues,type:"income",paymentMethod:"cash",incomeOccurrence:"2026-11-20"}));
  const [row]=await transactionsRepo.list();
  expect(row).toMatchObject({incomeOccurrence:"2026-11-20"});
  expect((await exportToJSON()).data.transactions[0]).toMatchObject({incomeOccurrence:"2026-11-20"});
  await act(async()=>result.current.updateTransaction(row!.id,{...baseValues,type:"income",paymentMethod:"cash",incomeOccurrence:null}));
  expect(await transactionsRepo.get(row!.id)).toMatchObject({incomeOccurrence:null});
  await act(async()=>result.current.updateTransaction(row!.id,{...baseValues}));
  expect(await transactionsRepo.get(row!.id)).not.toHaveProperty("incomeOccurrence");
});

});
