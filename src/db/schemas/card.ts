import { z } from 'zod';
import { CARD_SKINS, type CardSkin } from '@/lib/cards/skin';

export { CARD_SKINS };
export type { CardSkin };

/**
 * Card schema v3 — control-ingresos
 *
 * Migration from v2: `cardType` is added. Existing credit cards get
 * `cardType='credit'` on upgrade (see `db/database.ts` v3 upgrade).
 *
 * - `cardType: 'debit' | 'credit'`. Debit cards have no cut/pay cycle and
 *   no credit limit; those fields become optional at the schema level and
 *   are enforced via `.superRefine` below.
 * Credit cards need a cut day plus either a fixed calendar payment day
 * or a legacy offset. An explicit payment day takes precedence.
 */
/**
 * Acabado visual del plástico de la tarjeta.
 *
 * - `silver`: PLATA (plata con acento cobre)
 * - `ocean`: Mercado Pago (azul)
 * - `forest`: Stori (verde oscuro)
 * - `ink`: marino, por defecto de las tarjetas nuevas
 *
 * Es un atributo de la tarjeta (no se deduce del nombre): el nombre de
 * una tarjeta puede cambiar sin que cambie su acabado.
 */
export const CardSchema = z
  .object({
    id: z.uuid(),
    currency: z.string().length(3).optional(),
    bank: z.string().min(1).max(60),
    holderName: z.string().min(1).max(80),
    cardType: z.enum(['debit', 'credit']).default('credit'),
    cutDay: z.number().int().min(1).max(31).optional(),
    paymentDay: z.int().min(1).max(31).optional(),
    daysToPayAfterCut: z.number().int().min(1).max(90).optional(),
    creditLimit: z.int().positive().optional(),
    // Independent personal budget. Undefined means no budget; zero is valid.
    monthlySpendingLimit: z.int().nonnegative().optional(),
    priority: z.number().int().default(0),
    /**
     * Acabado del plástico. Ausente = se deduce del nombre (ver
     * `skinForBank` en `src/lib/cards/skin.ts`).
     */
    skin: z.enum(CARD_SKINS).optional(),
    /**
     * Tarjeta archivada: deja de aparecer en la cartera, pero conserva sus
     * deudas, movimientos y reglas de pagos fijos.
     * Ausente = activa.
     */
    archived: z.boolean().optional(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((data, ctx) => {
    if (data.cardType === 'credit') {
      if (data.cutDay === undefined) {
        ctx.addIssue({
          path: ['cutDay'],
          code: 'custom',
          message: 'Día de corte requerido para tarjetas de crédito',
        });
      }
      if (data.paymentDay === undefined && data.daysToPayAfterCut === undefined) {
        ctx.addIssue({
          path: ['paymentDay'],
          code: 'custom',
          message: 'Día de pago requerido para tarjetas de crédito',
        });
      }
    } else {
      // Debit: forbid credit-only fields explicitly so a stray value from a
      // legacy form submit doesn't leak through.
      if (data.cutDay !== undefined) {
        ctx.addIssue({
          path: ['cutDay'],
          code: 'custom',
          message: 'Las tarjetas de débito no tienen día de corte',
        });
      }
      if (data.paymentDay !== undefined) {
        ctx.addIssue({
          path: ['paymentDay'],
          code: 'custom',
          message: 'Las tarjetas de débito no tienen día de pago',
        });
      }
      if (data.daysToPayAfterCut !== undefined) {
        ctx.addIssue({
          path: ['daysToPayAfterCut'],
          code: 'custom',
          message: 'Las tarjetas de débito no tienen días para pagar',
        });
      }
      if (data.creditLimit !== undefined) {
        ctx.addIssue({
          path: ['creditLimit'],
          code: 'custom',
          message: 'Las tarjetas de débito no tienen límite de crédito',
        });
      }
    }
  });

export type Card = z.infer<typeof CardSchema>;
export type CardInput = Omit<Card, 'id' | 'createdAt' | 'updatedAt'>;
