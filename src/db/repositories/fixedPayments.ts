import { uuid } from '@/lib/id/uuid';
import { firstFixedPaymentDate } from '@/engine/fixedPayments';
import { toIsoDateString } from '@/lib/date/format';
import { db } from '../database';
import {
  FixedPaymentSchema,
  type FixedPayment,
  type FixedPaymentInput,
} from '../schemas/fixedPayment';

function parseForWrite(input: unknown): FixedPayment {
  const payment = FixedPaymentSchema.parse(input);
  if (payment.paymentMethod !== 'debit' && payment.paymentMethod !== 'credit') delete payment.cardId;
  if (payment.category === undefined) delete payment.category;
  if (payment.msiMonths === undefined) delete payment.msiMonths;
  return payment;
}

export const fixedPaymentsRepo = {
  async list(): Promise<FixedPayment[]> {
    return db.fixedPayments.orderBy('createdAt').toArray();
  },

  async get(id: string): Promise<FixedPayment | undefined> {
    return db.fixedPayments.get(id);
  },

  async create(input: FixedPaymentInput): Promise<FixedPayment> {
    const now = new Date().toISOString();
    const fp = parseForWrite({
      ...input,
      id: uuid(),
      currency:input.currency??(await db.settings.get("singleton"))?.currency??"MXN",
      startsOn: input.startsOn??toIsoDateString(firstFixedPaymentDate(input.paymentDay)),
      createdAt: now,
      updatedAt: now,
    });
    await db.fixedPayments.add(fp);
    return fp;
  },

  async update(id: string, patch: Partial<FixedPayment>): Promise<FixedPayment> {
    const existing = await db.fixedPayments.get(id);
    if (!existing) throw new Error(`FixedPayment ${id} not found`);
    const updated = parseForWrite({
      ...existing,
      ...patch,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    });
    await db.fixedPayments.put(updated);
    return updated;
  },

  async delete(id: string): Promise<void> {
    await db.fixedPayments.delete(id);
  },
};
