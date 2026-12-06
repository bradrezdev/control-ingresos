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

export const SettingsSchema = z.object({
  id: z.literal(SETTINGS_SINGLETON_ID),
  monthlyLimit: z.number().nonnegative(),
  currency: z.string().length(3).default('MXN'),
  incomeSchedule: IncomeScheduleSchema.optional(),
  updatedAt: z.iso.datetime(),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsInput = Omit<Settings, 'id' | 'updatedAt'>;
