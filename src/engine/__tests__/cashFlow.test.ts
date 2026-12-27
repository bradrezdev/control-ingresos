import { describe, it, expect } from 'vitest';
import { computeCashFlow } from '../cashFlow';
import type { CashFlow, IncomeSchedule } from '@/db/schemas/settings';
import type { Card, FixedPayment, Transaction } from '@/db/schemas';
import { SettingsSchema } from '@/db/schemas/settings';

const stamp='2026-12-01T12:00:00.000Z';
const card:Card={id:'11111111-1111-4111-8111-111111111111',bank:'Tarjeta A',holderName:'Prueba',cardType:'credit',cutDay:22,paymentDay:7,priority:0,createdAt:stamp,updatedAt:stamp};
const rent:FixedPayment={id:'22222222-2222-4222-8222-222222222222',description:'Alquiler',amount:50000,paymentDay:1,period:'monthly',paymentMethod:'cash',createdAt:stamp,updatedAt:stamp};
const credit:Transaction={id:'33333333-3333-4333-8333-333333333333',type:'expense',description:'Compra',amount:20000,currency:'MXN',date:'2026-12-20',paymentMethod:'credit',cardId:card.id};
const schedule:IncomeSchedule={frequency:'semimonthly',amountCents:200000,firstPayDay:1,secondPayDay:16};
const data={cards:[card],fixedPayments:[rent],transactions:[credit],currency:'MXN'};
const base:CashFlow={snapshot:{date:'2026-12-27',amountCents:100000,currency:'MXN'},entries:[]};
describe('flujo de efectivo',()=>{
  it('usa el saldo real, cobra en el vencimiento y lo arrastra a la segunda quincena',()=>{
    const first=computeCashFlow(data,schedule,base,'2027-01',1)!;
    expect(first.openingCents).toBe(100000);
    expect(first.rows.map(r=>[r.date,r.amountCents,r.balanceCents])).toEqual([
      ['2027-01-01',200000,300000],['2027-01-01',50000,250000],['2027-01-07',20000,230000]
    ]);
    expect(first.closingCents).toBe(230000);
    expect(computeCashFlow(data,schedule,base,'2027-01',2)!.openingCents).toBe(230000);
  });
  it('reemplaza la estimación con el estado de cuenta, conserva incógnitas y reserva lo no fechado',()=>{
    const flow:CashFlow={...base,entries:[
      {id:'card',label:'Tarjeta A',kind:'card',month:'2027-01',half:1,date:'2027-01-07',cardId:card.id,amountCents:30000},
      {id:'income',label:'Ingreso',kind:'income',month:'2027-01',half:1,date:'2027-01-01',amountCents:220000},
      {id:'water',label:'Agua',kind:'payment',month:'2027-01',half:1,amountCents:null},
      {id:'other',label:'Otro',kind:'payment',month:'2027-01',half:1,amountCents:12000}
    ]};
    const first=computeCashFlow(data,schedule,flow,'2027-01',1)!;
    expect(first.incomeCents).toBe(220000);
    expect(first.paymentsCents).toBe(92000);
    expect(first.unknown).toBe(1);
    expect(first.closingCents).toBe(228000);
    expect(first.rows.find(r=>r.id==='other')?.undated).toBe(true);
    expect(computeCashFlow(data,schedule,flow,'2027-01',2)!.priorUnknown).toBe(1);
    expect(SettingsSchema.parse({id:'singleton',monthlyLimit:0,currency:'MXN',updatedAt:stamp,cashFlow:flow}).cashFlow).toEqual(flow);
  });
  it('no duplica renta registrada ni ingresos ingresados; no usa movimientos anteriores al saldo',()=>{
    const actualRent:Transaction={id:'rent-tx',type:'expense',description:'Alquiler',amount:50000,currency:'MXN',date:'2027-01-01',paymentMethod:'cash'};
    const actualIncome:Transaction={id:'income-tx',type:'income',description:'Ingreso',amount:180000,currency:'MXN',date:'2027-01-01',paymentMethod:'transfer'};
    const actual={...data,transactions:[credit,actualRent,actualIncome]};
    expect(computeCashFlow(actual,schedule,base,'2027-01',1)!.paymentsCents).toBe(70000);
    expect(computeCashFlow(actual,schedule,base,'2027-01',1)!.incomeCents).toBe(180000);
    expect(computeCashFlow(actual,schedule,{...base,snapshot:{date:'2027-01-01',amountCents:230000,currency:'MXN'}},'2027-01',1)!.closingCents).toBe(210000);
  });
  it('ajusta un pago fijo sin duplicarlo y no lo recrea si se elimina',()=>{
    const entry={id:`payment:${rent.id}:2027-01-01`,label:'Alquiler',kind:'payment' as const,month:'2027-01',half:1 as const,date:'2027-01-01',amountCents:0};
    const flow={...base,entries:[entry]};
    expect(computeCashFlow(data,schedule,flow,'2027-01',1)!.paymentsCents).toBe(20000);
    expect(computeCashFlow({...data,fixedPayments:[]},schedule,flow,'2027-01',1)!.rows.some(row=>row.id===entry.id)).toBe(false);
  });
  it('advierte el déficit y rechaza un saldo de otra moneda o posterior a la quincena',()=>{
    expect(computeCashFlow(data,undefined,{...base,snapshot:{date:'2026-12-27',amountCents:100,currency:'MXN'}},'2027-01',1)!.minimumCents).toBe(-69900);
    expect(computeCashFlow({...data,currency:'USD'},schedule,base,'2027-01',1)).toBeNull();
    expect(computeCashFlow(data,schedule,base,'2026-12',1)).toBeNull();
  });
});
