import { describe,it,expect } from 'vitest';
import type { Card,FixedPayment,Transaction } from '@/db/schemas';
import { TransactionSchema } from '@/db/schemas/transaction';
import { CashFlowSchema, type CashFlow } from '@/db/schemas/settings';
import { computeDueMsiInstallments, computeMsiPlans, isoOf, purchaseDueDate, parseIsoDay } from '../wallet';
import { computeMonthlyPlanning, reconcileIncomeEvents } from '../planning';
import { computeCashFlow } from '../cashFlow';
import { getMsiInstallmentAmount } from '../msi';
import { summarizeMsiByTenure } from '../msiSummary';
import { simulatePurchase } from '../purchaseSimulation';
import { isFixedPaymentDueThisMonth, firstFixedPaymentDate } from '../fixedPayments';
import { computePeriodStats } from '@/features/transactions/computePeriodStats';
import { EMPTY_FILTER_STATE } from '@/features/transactions/types';
import { BackupPayloadSchema } from '@/lib/backup/schema';
import { db } from '@/db/database';
import { settingsRepo } from '@/db/repositories';
const stamp='2026-12-01T00:00:00.000Z';
const card:Card={id:'11111111-1111-4111-8111-111111111111',bank:'Prueba A',holderName:'Prueba',cardType:'credit',cutDay:13,paymentDay:2,priority:0,creditLimit:1000000,monthlySpendingLimit:100000,createdAt:stamp,updatedAt:stamp};
const plan:Transaction={id:'22222222-2222-4222-8222-222222222222',type:'expense_msi',amount:10001,currency:'MXN',description:'Plan de prueba',date:'2026-12-14',paymentMethod:'credit',cardId:card.id,msiMonths:3,msiStartDate:'2026-12-20',msiPlanRule:'spread'};
const recurring:FixedPayment={id:'33333333-3333-4333-8333-333333333333',description:'Plan recurrente',amount:10001,paymentMethod:'credit',cardId:card.id,paymentDay:10,period:'monthly',msiMonths:3,startsOn:'2027-01-01',createdAt:stamp,updatedAt:stamp};
const date=(day:string)=>parseIsoDay(day);

describe('auditoría contable reproducible',()=>{
 it('conserva todos los centavos para los 48 plazos y las tres reglas',()=>{
  for(let term=1;term<=48;term++)for(const rule of ['first','last','spread'] as const)for(const amount of [1,37,10001,999999]){
    const sum=Array.from({length:term},(_,i)=>getMsiInstallmentAmount(amount,term,i+1,rule)).reduce((a,b)=>a+b,0);
    expect(sum).toBe(amount);
  }
 });
 it('corrige cuotas históricas que caerían antes del corte de la compra y no multiplica una cuota redondeada',()=>{
  const schedule=computeDueMsiInstallments(plan,card);
  expect(schedule.map(p=>[isoOf(p.date),p.cents])).toEqual([['2027-02-02',3334],['2027-03-02',3334],['2027-04-02',3333]]);
  expect(computeMonthlyPlanning({cards:[card],transactions:[plan],fixedPayments:[],currency:'MXN'},date('2027-01-01')).payments.totalCents).toBe(0);
  expect(computeMonthlyPlanning({cards:[card],transactions:[plan],fixedPayments:[],currency:'MXN'},date('2027-02-01')).payments.totalCents).toBe(3334);
  expect(summarizeMsiByTenure([plan],date('2027-03-01'),[card])[3]?.totalDebt).toBe(6667);
  expect(computeMsiPlans([plan],card.id,date('2027-03-01'),card)[0]?.remainingCents).toBe(6667);
 });
 it('los cortes de fin de mes y febrero bisiesto no sitúan un pago antes de la compra',()=>{
  const c={...card,cutDay:31,paymentDay:30};
  expect(isoOf(purchaseDueDate(c,date('2028-02-29')))).toBe('2028-03-30');
  expect(isoOf(purchaseDueDate(c,date('2027-01-31')))).toBe('2027-02-28');
  for(let cutDay=1;cutDay<=31;cutDay++)for(let paymentDay=1;paymentDay<=31;paymentDay++){
    const a={...card,cutDay,paymentDay};
    for(const d of ['2026-12-31','2027-01-01','2027-02-28','2028-02-29'])expect(+purchaseDueDate(a,date(d))).toBeGreaterThanOrEqual(+date(d));
  }
 });
 it('un pago recurrente financiado se prorratea y no duplica una compra real idéntica',()=>{
  const actual:Transaction={...plan,description:recurring.description,date:'2027-01-10',msiStartDate:'2027-02-02'};
  for(const transactions of [[],[actual]]){
    const data={cards:[card],transactions,fixedPayments:[recurring],currency:'MXN'};
    expect(computeMonthlyPlanning(data,date('2027-01-01')).payments.totalCents).toBe(0);
    expect(computeMonthlyPlanning(data,date('2027-02-01')).payments.totalCents).toBe(3334);
    expect(computeMonthlyPlanning(data,date('2027-03-01')).payments.totalCents).toBe(6668);
    expect(computeMonthlyPlanning(data,date('2027-04-01')).payments.totalCents).toBe(10001);
  }
 });
 it('las fechas abiertas y monedas separadas coinciden con los movimientos; no considera transferencias internas consumo',()=>{
  const transactions:Transaction[]=[
   {id:'a',type:'expense',amount:5500,currency:'MXN',date:'2027-01-01',description:'Compra',paymentMethod:'cash'},
   {id:'b',type:'expense',amount:9000,currency:'USD',date:'2027-01-02',description:'Otra moneda',paymentMethod:'cash'},
   {id:'c',type:'expense',amount:3000,currency:'MXN',date:'2027-01-03',description:'Pago tarjeta',category:'Pago de tarjeta',paymentMethod:'transfer'},
   {id:'d',type:'income',amount:2600,currency:'MXN',date:'2026-12-31',description:'Ingreso',paymentMethod:'transfer'},
  ];
  const input={transactions,cards:[card],monthIso:'2027-02',currency:'MXN'};
  expect(computePeriodStats({...input,filters:{...EMPTY_FILTER_STATE,advanced:{...EMPTY_FILTER_STATE.advanced,fromDate:'2027-01-01'}}})).toEqual({spent:5500,received:0,msiCount:0});
  expect(computePeriodStats({...input,filters:{...EMPTY_FILTER_STATE,advanced:{...EMPTY_FILTER_STATE.advanced,toDate:'2027-01-01'}}})).toEqual({spent:5500,received:2600,msiCount:0});
 });
 it('no retrocede la recurrencia y mantiene el mes local del alta',()=>{
  expect(isFixedPaymentDueThisMonth(recurring,date('2026-12-01'))).toBe(false);
  const anchored={...recurring,startsOn:'2026-12-31',createdAt:'2027-01-01T05:30:00Z',period:'bimonthly' as const};
  expect(isFixedPaymentDueThisMonth(anchored,date('2026-12-01'))).toBe(true);
  expect(isFixedPaymentDueThisMonth(anchored,date('2027-01-01'))).toBe(false);
  expect(firstFixedPaymentDate(10,new Date(2026,11,27))).toEqual(new Date(2027,0,10));
  expect(firstFixedPaymentDate(31,new Date(2027,1,20))).toEqual(new Date(2027,1,28));
 });
 it('conserva una obligación vencida explícitamente pendiente y evalúa una compra con saldo real',()=>{
  const flow:CashFlow={snapshot:{date:'2027-01-05',amountCents:5000,currency:'MXN'},entries:[
   {id:'owed',kind:'card',label:card.bank,cardId:card.id,date:'2027-01-02',month:'2027-01',half:1,amountCents:1000}
  ]};
  const data={cards:[card],transactions:[],fixedPayments:[],currency:'MXN',cashFlow:flow};
  expect(computeCashFlow(data,undefined,flow,'2027-01',1)!.closingCents).toBe(4000);
  const simulation=simulatePurchase(data,{type:'expense',amount:4500,date:'2027-01-05',paymentMethod:'cash'});
  expect(simulation).toMatchObject({status:'ready',firstCashDeficit:{flow:{minimumCents:-500}}});
 });
 it('reemplaza cobros esperados por depósitos registrados del mismo día y suma ingresos adicionales',()=>{
   const schedule={frequency:"semimonthly" as const,amountCents:10000,firstPayDay:1,secondPayDay:16};
   const transactions:Transaction[]=[
    {id:"income-1",type:"income",description:"Nómina",amount:12000,date:"2027-01-01",currency:"MXN",paymentMethod:"transfer"},
    {id:"income-2",type:"income",description:"Extra",amount:3000,date:"2027-01-06",currency:"MXN",paymentMethod:"cash"},
   ];
   const rows=reconcileIncomeEvents(schedule,date("2027-01-01"),undefined,transactions,"MXN");
   expect(rows.reduce((sum,row)=>sum+row.amountCents,0)).toBe(25000);
   expect(rows.filter(row=>row.date==="2027-01-01")).toHaveLength(1);
 });
 it('rechaza centavos fraccionarios, identificadores y anulaciones duplicadas',()=>{
  expect(TransactionSchema.safeParse({...plan,amount:123.4}).success).toBe(false);
  expect(BackupPayloadSchema.safeParse({version:3,appName:'control-ingresos',exportedAt:stamp,data:{transactions:[plan,plan],cards:[card],fixedPayments:[]}}).success).toBe(false);
  const entry={id:'x',kind:'card',label:'Tarjeta',cardId:card.id,date:'2027-01-02',month:'2027-01',half:1,amountCents:100};
  expect(CashFlowSchema.safeParse({entries:[entry,{...entry,id:'y'}]}).success).toBe(false);
 });
 it('el cambio de moneda etiqueta los saldos existentes sin alterarlos',async()=>{
  await db.transaction('rw',db.settings,db.cards,db.fixedPayments,async()=>{
   await db.settings.clear();await db.cards.clear();await db.fixedPayments.clear();
   await db.cards.add(card);await db.fixedPayments.add(recurring);
  });
  await settingsRepo.update({currency:'MXN'});await settingsRepo.update({currency:'USD'});
  expect(await db.cards.get(card.id)).toMatchObject({currency:'MXN',creditLimit:1000000});
  expect(await db.fixedPayments.get(recurring.id)).toMatchObject({currency:'MXN',amount:10001});
  expect(computeMonthlyPlanning({cards:await db.cards.toArray(),transactions:[],fixedPayments:await db.fixedPayments.toArray(),currency:'USD'},date('2027-02-01')).payments.totalCents).toBe(0);
 });
});
