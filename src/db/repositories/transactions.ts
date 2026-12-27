import { db } from '../database';
import {
  TransactionSchema,
  type Transaction,
  type TransactionInput,
} from '../schemas/transaction';
import { SETTINGS_SINGLETON_ID } from "../schemas/settings";
import { uuid } from '@/lib/id/uuid';
import { normalizeToDateString } from '@/lib/date/local';

/**
 * Read-through normalizer for legacy rows. Filas creadas con la v1 del
 * schema (date en formato `...T00:00:00.000Z`) se normalizan a date-only
 * al salir del repo. Es idempotente: filas nuevas (que ya son date-only)
 * pasan sin tocarse.
 */
function normalizeDateFields(tx: Transaction): Transaction {
  const next: Transaction = {
    ...tx,
    date: normalizeToDateString(tx.date),
  };
  if (next.type === 'expense_msi') {
    (next as { msiStartDate: string }).msiStartDate = normalizeToDateString(
      next.msiStartDate,
    );
  }
  return next;
}

/** Drop fields from a prior transaction type or payment method on writes. */
function parseForWrite(candidate: unknown): Transaction {
  const transaction = TransactionSchema.parse(candidate);
  if (transaction.type === 'expense' && transaction.paymentMethod !== 'debit' && transaction.paymentMethod !== 'credit') {
    delete transaction.cardId;
  }
  return transaction;
}

export const transactionsRepo = {
  async list(): Promise<Transaction[]> {
    const all = await db.transactions.orderBy('date').reverse().toArray();
    return all.map(normalizeDateFields);
  },

  async get(id: string): Promise<Transaction | undefined> {
    const tx = await db.transactions.get(id);
    return tx ? normalizeDateFields(tx) : undefined;
  },

  async create(input: TransactionInput): Promise<Transaction> {
    const tx = parseForWrite({ ...input, ...(input.type==="expense_msi"?{msiPlanRule:input.msiPlanRule??"spread"}:{}),id: uuid() });
    // An older backup did not record which transactions were included in
    // its closing balance. Capture the existing same-day IDs before the
    // first new same-day movement, without changing the reported balance.
    await db.transaction("rw",db.transactions,db.settings,async()=>{
      const settings=await db.settings.get(SETTINGS_SINGLETON_ID);
      const flow=settings?.cashFlow;
      const snapshot=flow?.snapshot;
      if(settings&&flow){
        const captureCash=!!snapshot&&snapshot.date===tx.date&&snapshot.currency===tx.currency&&
          tx.paymentMethod!=="credit"&&!snapshot.includedTransactionIds;
        const captureCard=tx.paymentMethod==="credit"&&flow.entries.some(entry=>entry.kind==="card"&&
          entry.cardId===tx.cardId&&entry.observedOn===tx.date&&!entry.includedTransactionIds&&
          (entry.currency??snapshot?.currency??settings.currency)===tx.currency);
        if(captureCash||captureCard){
          const today=(await db.transactions.toArray()).filter(row=>normalizeToDateString(row.date)===tx.date&&row.currency===tx.currency);
          const updatedSnapshot=captureCash&&snapshot?{...snapshot,includedTransactionIds:today.filter(row=>row.paymentMethod!=="credit").map(row=>row.id)}:snapshot;
          const entries=flow.entries.map(entry=>captureCard&&tx.paymentMethod==="credit"&&entry.kind==="card"&&
            entry.cardId===tx.cardId&&entry.observedOn===tx.date&&!entry.includedTransactionIds&&
            (entry.currency??snapshot?.currency??settings.currency)===tx.currency
              ? {...entry,includedTransactionIds:today.filter(row=>row.paymentMethod==="credit"&&row.cardId===tx.cardId).map(row=>row.id)}:entry);
          await db.settings.put({...settings,cashFlow:{...flow,entries,...(updatedSnapshot?{snapshot:updatedSnapshot}:{})}});
        }
      }
      await db.transactions.add(tx);
    });
    return tx;
  },

  async update(id: string, patch: Partial<Transaction>): Promise<Transaction> {
    const existing = await db.transactions.get(id);
    if (!existing) throw new Error(`Transaction ${id} not found`);
    const updated = parseForWrite({ ...existing, ...patch, ...(existing.type!=="expense_msi"&&patch.type==="expense_msi"?{msiPlanRule:"spread"}:{}),id: existing.id });
    await db.transactions.put(updated);
    return updated;
  },

  async delete(id: string): Promise<void> {
    await db.transactions.delete(id);
  },

  async listForCard(cardId: string): Promise<Transaction[]> {
    return db.transactions.where('cardId').equals(cardId).toArray();
  },

  async listMsiForCard(cardId: string): Promise<Transaction[]> {
    const all = await db.transactions.where('cardId').equals(cardId).toArray();
    return all.filter((tx) => tx.type === 'expense_msi');
  },

  async listForDateRange(fromIso: string, toIso: string): Promise<Transaction[]> {
    return db.transactions
      .where('date')
      .between(fromIso, toIso, true, true)
      .toArray();
  },
};
