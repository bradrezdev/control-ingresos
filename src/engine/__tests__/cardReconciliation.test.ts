import {describe,it,expect} from 'vitest';
import {computeCreditCycleBudget,computeMonthlyPlanning,computeReconciledPayment,type PlanningData} from '../planning';
import {computeCashFlow} from '../cashFlow';
import {computeDashboardSummary} from '@/features/dashboard/computeDashboardSummary';
import type {CashFlow} from '@/db/schemas/settings';
import type {Card,Transaction,FixedPayment} from '@/db/schemas';
const stamp='2026-10-01T00:00:00.000Z';
const card:Card={id:'11111111-1111-4111-8111-111111111111',bank:'Tarjeta de prueba',holderName:'Prueba',cardType:'credit',cutDay:13,paymentDay:2,creditLimit:1000000,monthlySpendingLimit:500000,priority:0,createdAt:stamp,updatedAt:stamp};
const expense=(id:string,date:string,amount:number):Transaction=>({id,type:'expense',description:id,currency:'MXN',paymentMethod:'credit',cardId:card.id,date,amount});
const fixed:FixedPayment={id:'22222222-2222-4222-8222-222222222222',description:'Suscripción',amount:10000,paymentDay:7,period:'monthly',paymentMethod:'credit',cardId:card.id,createdAt:stamp,updatedAt:stamp};
const flow:CashFlow={snapshot:{date:'2026-12-27',amountCents:1000000,currency:'MXN'},entries:[
 {id:'closed',kind:'card',label:card.bank,cardId:card.id,month:'2027-01',half:1,date:'2027-01-02',amountCents:450000},
 {id:'open',kind:'card',label:card.bank,cardId:card.id,month:'2027-02',half:1,date:'2027-02-02',amountCents:320000,observedOn:'2026-12-27',creditAvailableCents:230000,currency:'MXN'},
]};
const data:PlanningData={cards:[card],transactions:[expense('old','2026-12-05',700000),expense('included','2026-12-16',100000),expense('new','2026-12-29',20000)],fixedPayments:[fixed],currency:'MXN',cashFlow:flow};
const dec27=new Date('2026-12-27T00:00:00.000Z');
describe('card reconciliation',()=>{
 it('uses a closed statement in every paying-month calculation instead of the old charges',()=>{
   const january=computeMonthlyPlanning(data,new Date('2027-01-01T00:00:00Z'));
   expect(january.payments.firstCents).toBe(450000);
   expect(computeReconciledPayment(data,card,dec27).totalCents).toBe(450000);
   expect(computeCashFlow(data,undefined,flow,'2027-01',1)!.paymentsCents).toBe(450000);
   expect(computeCreditCycleBudget(data,card,new Date('2027-01-02T00:00:00Z'),dec27)).toMatchObject({spentCents:450000,projectedCents:450000,estimatedCents:0,confirmed:true,creditAvailableCents:230000});
 });
 it('keeps open-cycle reported spend separate from subsequent purchases and recurring forecasts',()=>{
   const feb=new Date('2027-02-02T00:00:00Z');
   expect(computeCreditCycleBudget(data,card,feb,dec27)).toMatchObject({spentCents:320000,projectedCents:350000,estimatedCents:30000,availableCents:180000,creditAvailableCents:230000,observedOn:'2026-12-27'});
   expect(computeCreditCycleBudget(data,card,feb,new Date('2026-12-30T00:00:00Z')).spentCents).toBe(340000);
   expect(computeMonthlyPlanning(data,feb).payments.firstCents).toBe(350000);
 });
 it('moves the card carousel to the next distinct billing cycle and keeps fortnight payments tied to due month',()=>{
   const input={...data,settings:{currency:'MXN',monthlyLimit:0,cashFlow:flow}};
   const current=computeDashboardSummary(input,'current',{today:new Date(2026,11,27)});
   const next=computeDashboardSummary(input,'next',{today:new Date(2026,11,27)});
   expect(current.activeCards[0]).toMatchObject({cutDate:new Date('2026-12-13T00:00:00Z'),paymentDate:new Date('2027-01-02T00:00:00Z'),budget:{spentCents:450000}});
   expect(next.activeCards[0]).toMatchObject({cutDate:new Date('2027-01-13T00:00:00Z'),paymentDate:new Date('2027-02-02T00:00:00Z'),budget:{spentCents:320000}});
   expect(next.payments.firstCents).toBe(450000);
 });
 it("includes one-off cash commitments in both fortnight totals and flags unknown bills",()=>{
   const expanded={...flow,entries:[...flow.entries,
    {id:"one-off",kind:"payment" as const,label:"Seguro",month:"2027-01",half:1 as const,amountCents:10000},
    {id:"unknown",kind:"payment" as const,label:"Servicio",month:"2027-01",half:1 as const,amountCents:null},
   ]};
   const planning=computeMonthlyPlanning({...data,cashFlow:expanded},new Date("2027-01-01"));
   expect(planning.payments.firstCents).toBe(460000);
   expect(planning.payments.pendingAmounts).toBe(1);
   expect(computeCashFlow(data,undefined,expanded,"2027-01",1)!.paymentsCents).toBe(460000);
 });

});
