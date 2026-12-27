import type { FixedPayment } from '@/db/schemas/fixedPayment';

/**
 * Devuelve true si el pago fijo aplica este mes.
 *
 * - `monthly`: siempre true.
 * - `bimonthly`: aplica en meses pares desde la creación (monthsDiff % 2 === 0).
 * - `quarterly`: aplica cada 3 meses (monthsDiff % 3 === 0).
 *
 * El conteo `monthsDiff` se hace en UTC para evitar drift por zona horaria.
 * Si createdAt es el mismo mes que today → monthsDiff=0 → siempre aplica
 * independientemente del período.
 */
export function isFixedPaymentDueThisMonth(
  fp: FixedPayment,
  today: Date,
): boolean {
  const currentMonth = today.getUTCMonth() + 1;
  const currentYear = today.getUTCFullYear();
  const createdDate = new Date(fp.startsOn??fp.createdAt);
  const createdMonth = createdDate.getUTCMonth() + 1;
  const createdYear = createdDate.getUTCFullYear();
  const monthsDiff =
    (currentYear - createdYear) * 12 + (currentMonth - createdMonth);

  if (monthsDiff<0)return false;
  if(fp.period==='monthly')return true;
  if (fp.period === 'bimonthly') return monthsDiff % 2 === 0;
  if (fp.period === 'quarterly') return monthsDiff % 3 === 0;
  return false;
}

/** First recurrence created today: a day already passed is not a new
 * historical bill. A new 15th-day payment created on the 20th starts on
 * the next month's 15th, then follows its chosen cadence. */
export function firstFixedPaymentDate(paymentDay:number,now:Date=new Date()):Date {
  const year=now.getFullYear(),month=now.getMonth();
  const make=(offset:number)=>{
    const last=new Date(year,month+offset+1,0).getDate();
    return new Date(year,month+offset,Math.min(paymentDay,last));
  };
  const first=make(0),today=new Date(year,month,now.getDate());
  return +first<+today?make(1):first;
}
