import { z } from 'zod';

export const SETTINGS_SINGLETON_ID = 'singleton' as const;

const payDay = z.int().min(1).max(31);
const payDayOrEnd = z.union([payDay, z.literal('end_of_month')]);
const amountCents = z.int().positive();

export const IncomeScheduleSchema = z.discriminatedUnion('frequency', [
  z.object({ frequency: z.literal('weekly'), amountCents, anchorDate: z.iso.date() }),
  z.object({
    frequency: z.literal('semimonthly'),
    amountCents,
    firstPayDay: z.int().min(1).max(15),
    secondPayDay: z.union([z.int().min(16).max(31), z.literal('end_of_month')]),
  }),
  z.object({ frequency: z.literal('monthly'), amountCents, payDay: payDayOrEnd }),
]);

export type IncomeSchedule = z.infer<typeof IncomeScheduleSchema>;

// Cash-flow data lives with the local settings and travels in JSON backups.
const periodFields = {
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  half: z.union([z.literal(1), z.literal(2)]),
};

export const CashFlowEntrySchema = z.object({
  id: z.string().min(1).max(180),
  kind: z.enum(['payment', 'card', 'income']),
  label: z.string().trim().min(1).max(120),
  amountCents: z.int().nonnegative().nullable(),
  ...periodFields,
  date: z.iso.date().optional(),
  cardId: z.uuid().optional(),
  // An open cycle is a snapshot, not a finalized statement.
  observedOn: z.iso.date().optional(),
  includedTransactionIds: z.array(z.uuid()).optional(),
  creditAvailableCents: z.int().nonnegative().optional(),
  currency: z.string().length(3).optional(),
}).superRefine((entry, ctx) => {
  if (entry.date && (entry.date.slice(0,7) !== entry.month ||
      (Number(entry.date.slice(8)) <= 15 ? 1 : 2) !== entry.half)) {
    ctx.addIssue({code:'custom', path:['date'], message:'Fecha fuera de la quincena'});
  }
  if (entry.observedOn && (entry.kind !== 'card' || !entry.date || entry.observedOn > entry.date)) {
    ctx.addIssue({code:'custom', path:['observedOn'], message:'Fecha de consulta inválida'});
  }
  if (entry.kind !== 'payment' && (!entry.date || entry.amountCents === null ||
      (entry.kind === 'card' && !entry.cardId))) {
    ctx.addIssue({code:'custom', message:'La confirmación requiere fecha e importe'});
  }
});
export const CashFlowSchema = z.object({
  snapshot: z.object({ date: z.iso.date(), amountCents: z.int(), currency: z.string().length(3), includedTransactionIds: z.array(z.uuid()).optional() }).optional(),
  entries: z.array(CashFlowEntrySchema).default([]),
}).superRefine((flow,ctx)=>{
  const ids=new Set<string>(),keys=new Set<string>();
  flow.entries.forEach((entry,index)=>{
    const key=entry.kind==="card"?`card:${entry.cardId}:${entry.date}:${entry.currency??flow.snapshot?.currency??""}`:entry.kind==="income"?`income:${entry.date}`:null;
    if(ids.has(entry.id)||(key&&keys.has(key)))ctx.addIssue({code:"custom",path:["entries",index],message:"Ajuste de flujo duplicado"});
    ids.add(entry.id);if(key)keys.add(key);
  });
});
export type CashFlowEntry = z.infer<typeof CashFlowEntrySchema>;
export type CashFlow = z.infer<typeof CashFlowSchema>;

export const SettingsSchema = z.object({
  id: z.literal(SETTINGS_SINGLETON_ID),
  monthlyLimit: z.int().nonnegative(),
  currency: z.string().length(3).default('MXN'),
  incomeSchedule: IncomeScheduleSchema.optional(),
  cashFlow: CashFlowSchema.optional(),
  detailedView: z.boolean().optional(),
  updatedAt: z.iso.datetime(),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsInput = Omit<Settings, 'id' | 'updatedAt'>;
