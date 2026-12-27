import { describe, it, expect } from 'vitest';
import { computeCashFlow, computePaymentCalendar } from '../cashFlow';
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
    const actualIncome:Transaction={id:'income-tx',type:'income',description:'Ingreso',incomeOccurrence:'2027-01-01',amount:180000,currency:'MXN',date:'2027-01-01',paymentMethod:'transfer'};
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

describe('calendario derivado de los movimientos',()=>{
  const tx=(id:string,description:string,date:string,amount:number,method:'cash'|'transfer'|'debit'='cash'):Transaction=>({
    id,description,date,amount,currency:'MXN',type:'expense',paymentMethod:method,
    ...(method==='debit'?{cardId:'debit'}:{})
  });
  const january='2027-01';
  it('muestra todos los movimientos incluso sin saldo, y conserva los cargos a crédito en su vencimiento',()=>{
    const actual={...data,transactions:[credit,tx('cash','Comida','2027-01-03',400),tx('debit','Gasolina','2027-01-04',500,'debit'),tx('transfer','Internet','2027-01-05',600,'transfer'),{id:'salary',description:'Nómina',currency:'MXN',type:'income' as const,amount:210000,date:'2027-01-01',paymentMethod:'transfer' as const}]};
    const rows=computePaymentCalendar(actual,schedule,{entries:[]},january,1);
    expect(rows.map(r=>[r.label,r.amountCents])).toEqual([['Nómina',210000],['Alquiler',50000],['Comida',400],['Gasolina',500],['Internet',600],['Tarjeta A',20000]]);
    expect(computeCashFlow(actual,schedule,{entries:[]},january,1)).toBeNull();
  });
  it('se actualiza al registrar, editar y borrar, sin crear registros de calendario',()=>{
    const initial=computeCashFlow(data,schedule,base,january,1)!;
    const direct=tx('test','Clases','2027-01-10',2000);
    const entered={...data,transactions:[...data.transactions,direct]};
    expect(computeCashFlow(entered,schedule,base,january,1)!.closingCents).toBe(initial.closingCents-2000);
    expect(computeCashFlow({...entered,transactions:[credit,{...direct,amount:3000}]},schedule,base,january,1)!.closingCents).toBe(initial.closingCents-3000);
    expect(computePaymentCalendar({...entered,transactions:[credit]},schedule,base,january,1).some(r=>r.transactionId==='test')).toBe(false);
    expect(base.entries).toHaveLength(0);
  });
  it('mantiene el historial visible y no resta dos veces los movimientos incluidos en el saldo',()=>{
    const included=tx('included','Comida','2027-01-05',4000);
    const newExpense=tx('new','Gasolina','2027-01-05',1000);
    const flow:CashFlow={entries:[],snapshot:{date:'2027-01-05',currency:'MXN',amountCents:100000,includedTransactionIds:['included']}};
    const actual={...data,transactions:[credit,included,newExpense]};
    expect(computePaymentCalendar(actual,schedule,flow,january,1).map(r=>r.label)).toContain('Comida');
    const result=computeCashFlow(actual,schedule,flow,january,1)!;
    expect(result.paymentsCents).toBe(21000);
    expect(result.closingCents).toBe(79000);
    expect(result.rows.some(r=>r.transactionId==='included')).toBe(false);
  });
  it('concilia el pago antiguo sin importe con el nuevo movimiento y no deja un pendiente duplicado',()=>{
    const flow:CashFlow={...base,entries:[{id:'old-water',kind:'payment',label:'Agua',amountCents:null,month:january,half:1}]};
    const actual={...data,transactions:[credit,tx('water','Agua','2027-01-08',12345)]};
    const rows=computePaymentCalendar(actual,schedule,flow,january,1);
    expect(rows.filter(r=>r.label==='Agua')).toMatchObject([{amountCents:12345,source:'recorded'}]);
    const result=computeCashFlow(actual,schedule,flow,january,1)!;
    expect(result.unknown).toBe(0);
    expect(result.paymentsCents).toBe(82345);
  });
  it('no muestra ajustes de otra moneda y no duplica un pago fijo registrado',()=>{
    const flow:CashFlow={...base,entries:[{id:'foreign',kind:'payment',month:january,half:1,label:'USD',currency:'USD',amountCents:500}]};
    const actual={...data,transactions:[credit,tx('rent','Alquiler','2027-01-01',50000)]};
    const rows=computePaymentCalendar(actual,schedule,flow,january,1);
    expect(rows.filter(r=>r.label==='Alquiler')).toHaveLength(1);
    expect(rows.some(r=>r.label==='USD')).toBe(false);
  });
});

it('reemplaza una previsión fija por su importe real, aun cuando cambie el precio',()=>{
  const actual={...data,transactions:[credit,{id:'new-rent',type:'expense' as const,description:'Alquiler',currency:'MXN',paymentMethod:'cash' as const,date:'2027-01-01',amount:52000}]};
  const rows=computePaymentCalendar(actual,schedule,base,'2027-01',1);
  expect(rows.filter(r=>r.label==='Alquiler')).toMatchObject([{amountCents:52000,source:'recorded'}]);
  expect(computeCashFlow(actual,schedule,base,'2027-01',1)!.paymentsCents).toBe(72000);
});

describe("conciliación explícita de ingresos",()=>{
  const monthly={frequency:"monthly" as const,payDay:15,amountCents:500000};
  const forecastDay="2027-01-15";
  const extra:Transaction={id:"sale",type:"income",description:"Venta",date:forecastDay,currency:"MXN",amount:20000,paymentMethod:"cash",incomeOccurrence:null};
  const salary:Transaction={id:"salary",type:"income",description:"Pago empresa",date:forecastDay,currency:"MXN",amount:480000,paymentMethod:"transfer",incomeOccurrence:forecastDay};
  const input={cards:[],fixedPayments:[],currency:"MXN",transactions:[extra]};
  const opening:CashFlow={entries:[],snapshot:{date:"2026-12-31",amountCents:0,currency:"MXN"}};
  it("conserva un ingreso adicional aunque coincida con la nómina prevista",()=>{
    const rows=computePaymentCalendar(input,monthly,opening,"2027-01",1);
    expect(rows.map(r=>r.amountCents).sort((a,b)=>a!-b!)).toEqual([20000,500000]);
    expect(computeCashFlow(input,monthly,opening,"2027-01",1)!.closingCents).toBe(520000);
    const sameAmount={...extra,amount:500000};
    expect(computeCashFlow({...input,transactions:[sameAmount]},monthly,opening,"2027-01",1)!.closingCents).toBe(1000000);
  });
  it("el salario real sustituye el previsto una vez aunque tenga otro importe, y al borrarlo vuelve la previsión",()=>{
    expect(computeCashFlow({...input,transactions:[extra,salary]},monthly,opening,"2027-01",1)!.closingCents).toBe(500000);
    expect(computeCashFlow({...input,transactions:[extra,{...salary,amount:510000}]},monthly,opening,"2027-01",1)!.closingCents).toBe(530000);
    expect(computeCashFlow(input,monthly,opening,"2027-01",1)!.closingCents).toBe(520000);
  });
  it("admite el cobro anticipado de otra quincena o mes sin mover el dinero de su fecha real",()=>{
    const early={...salary,date:"2026-12-31"};
    const earlyInput={...input,transactions:[extra,early]};
    expect(computePaymentCalendar(earlyInput,monthly,opening,"2027-01",1).map(r=>r.amountCents)).toEqual([20000]);
    expect(computePaymentCalendar(earlyInput,monthly,opening,"2026-12",2).map(r=>r.amountCents)).toEqual([480000]);
  });
  it("preserva conciliaciones antiguas de nómina identificable y evita inferir por fecha o importe",()=>{
    const legacySale={...extra,incomeOccurrence:undefined,amount:500000};
    const legacySalary={...salary,description:"Nómina",incomeOccurrence:undefined};
    expect(computeCashFlow({...input,transactions:[legacySale]},monthly,opening,"2027-01",1)!.incomeCents).toBe(1000000);
    expect(computeCashFlow({...input,transactions:[legacySalary,extra]},monthly,opening,"2027-01",1)!.incomeCents).toBe(500000);
  });
});
