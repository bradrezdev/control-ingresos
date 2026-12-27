import { db } from '../database';
import {
  SettingsSchema,
  SETTINGS_SINGLETON_ID,
  type Settings,
  type SettingsInput,
} from '../schemas/settings';

const DEFAULT_SETTINGS: Settings = {
  id: SETTINGS_SINGLETON_ID,
  monthlyLimit: 0,
  currency: 'MXN',
  updatedAt: new Date(0).toISOString(),
};

// Legacy records inherited the original settings currency. Preserve it
// before switching, rather than re-labelling amounts without conversion.
export async function stampLegacyCurrency(currency:string) {
  await db.cards.toCollection().modify(card=>{if(!card.currency)card.currency=currency;});
  await db.fixedPayments.toCollection().modify(payment=>{if(!payment.currency)payment.currency=currency;});
}

export const settingsRepo = {
  async getOrCreate(): Promise<Settings> {
    const existing = await db.settings.get(SETTINGS_SINGLETON_ID);
    if (existing) return existing;
    const now = new Date().toISOString();
    const fresh: Settings = {
      ...DEFAULT_SETTINGS,
      updatedAt: now,
    };
    SettingsSchema.parse(fresh);
    await db.settings.put(fresh);
    return fresh;
  },

  async get(): Promise<Settings | undefined> {
    return db.settings.get(SETTINGS_SINGLETON_ID);
  },

  async update(patch: Partial<SettingsInput>): Promise<Settings> {
    return db.transaction("rw",db.settings,db.cards,db.fixedPayments,async()=>{
      const existing = await this.getOrCreate();
      const updated: Settings = {
        ...existing,
        ...patch,
        id: SETTINGS_SINGLETON_ID,
        updatedAt: new Date().toISOString(),
      };
      SettingsSchema.parse(updated);
      if(updated.currency!==existing.currency)await stampLegacyCurrency(existing.currency);
      await db.settings.put(updated);
      return updated;
    });
  },
};
