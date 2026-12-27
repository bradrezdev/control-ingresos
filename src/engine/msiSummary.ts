import type { Card } from "@/db/schemas/card";
import { computeDueMsiInstallments } from "./wallet";
import type { Transaction } from '@/db/schemas/transaction';
import { MSI_TERM, type MsiTerm } from '@/db/schemas/transaction';
import {
  computeMsiSchedule,
} from './msi';

export interface MsiTenureSummary {
  activeCount: number;
  totalDebt: number;
}

/**
 * Agrupa las MSI activas por plazo y devuelve, para cada plazo, cuántas MSI
 * tienen cuotas programadas desde este mes y su suma exacta. Incluye compras
 * registradas cuya primera cuota todavía no vence.
 *
 * `totalDebt` = suma sobre cada MSI activa de
 *   (suma de cada cuota pendiente, sin multiplicar un importe redondeado)
 *
 * El monto mensual respeta el invariante del motor: la última cuota absorbe
 * el residuo (getMsiInstallmentAmount en vez del cálculo duplicado anterior).
 *
 * Notas:
 *  - El record se pre-rellena con TODOS los plazos de `MSI_TERM` (1..48), así
 *    cualquier acceso `result[t]` con `t ∈ MSI_TERM` está garantizado a
 *    devolver una entrada. Se usa non-null assertion en los accesos por dos
 *    razones: (1) `MsiTerm = number` hace que TS marque `Record<MsiTerm, X>`
 *    como posiblemente `undefined` por `noUncheckedIndexedAccess`; (2) reescribir
 *    a `Map` rompería la firma pública usada por `MsiSummary`.
 */
export function summarizeMsiByTenure(
  transactions: Transaction[],
  today: Date,
  cards?:Card[],
): Record<MsiTerm, MsiTenureSummary> {
  const result = {} as Record<MsiTerm, MsiTenureSummary>;
  for (const t of MSI_TERM) {
    result[t] = { activeCount: 0, totalDebt: 0 };
  }

  for (const tx of transactions) {
    if (tx.type !== 'expense_msi') continue;
    const term = tx.msiMonths as MsiTerm;
    const reference=today.getUTCFullYear()*12+today.getUTCMonth();
    const purchase=new Date(tx.date);
    if(purchase.getUTCFullYear()*12+purchase.getUTCMonth()>reference)continue;
    const card=cards?.find(c=>c.id===tx.cardId);
    const schedule=card?computeDueMsiInstallments(tx,card).map(row=>({year:row.date.getUTCFullYear(),month:row.date.getUTCMonth()+1,amount:row.cents})):computeMsiSchedule(tx,today);
    const pending=schedule.filter(row=>row.year*12+row.month-1>=reference);
    if(!pending.length)continue;
    // `term` viene de tx.msiMonths que Zod valida en 1..48; el record fue
    // pre-rellenado con todos esos plazos, así que el bucket existe.
    const bucket = result[term];
    if (!bucket) continue;
    bucket.activeCount += 1;
    bucket.totalDebt += pending.reduce((sum,row)=>sum+row.amount,0);
  }

  return result;
}
