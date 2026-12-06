import { describe, expect, it } from 'vitest';
import type { Card, FixedPayment, Transaction } from '@/db/schemas';
import { computeCategoryAverages, computeMonthlyPlanning, computeProjectedBalance, generateIncomeEvents } from '../planning';
import { parseIsoDay } from '../wallet';

const stamp = '2025-10-01T00:00:00.000Z';
const card = (id: string, extra: Partial<Card> = {}): Card => ({
  id, bank: id, holderName: 'Bryan', cardType: 'credit', cutDay: 10,
  daysToPayAfterCut: 5, createdAt: stamp, updatedAt: stamp, priority: 0, ...extra,
});
const expense = (id: string, date: string, amount: number, extra: Partial<Extract<Transaction, {type:'expense'}>> = {}): Transaction => ({
  id, date, amount, type:'expense', currency:'MXN', description:id, paymentMethod:'cash', ...extra,
});
const fixed = (extra: Partial<FixedPayment> = {}): FixedPayment => ({
  id:'rule', amount:170, description:'Música', paymentDay:8, period:'monthly',
  cardId:'a', paymentMethod:'credit', createdAt:stamp, updatedAt:stamp, ...extra,
});

describe('planificación financiera', () => {
  it('agrupa por vencimientos del 15 y 16 de enero, incluyendo tarjetas archivadas', () => {
    const plan = computeMonthlyPlanning({
      cards:[card('a',{ monthlySpendingLimit:0 }), card('b',{ cutDay:11, archived:true })],
      transactions:[expense('a1','2025-12-31',100,{cardId:'a',paymentMethod:'credit'}), expense('b1','2026-01-11',200,{cardId:'b',paymentMethod:'credit'})],
      fixedPayments:[],
    }, parseIsoDay('2026-01-01'));
    expect(plan.payments).toEqual({firstCents:100,secondCents:200,totalCents:300});
    expect(plan.cardBudgets.a).toMatchObject({spentCents:100,limitCents:0,availableCents:0,exceededCents:100,percent:null});
    expect(plan.cardBudgets.b?.limitCents).toBeNull();
  });

  it('agrupa dos ciclos de una tarjeta en el mismo mes sin duplicar una cuota MSI', () => {
    const plan = computeMonthlyPlanning({
      cards:[card('a',{cutDay:31,daysToPayAfterCut:1})],
      transactions:[
        expense('a1','2028-01-31',90,{cardId:'a',paymentMethod:'credit'}),
        {id:'msi',type:'expense_msi',cardId:'a',date:'2027-12-12',amount:302,currency:'MXN',description:'Laptop',paymentMethod:'credit',msiStartDate:'2028-01-01',msiMonths:3,msiPlanRule:'spread'},
      ],
      fixedPayments:[],
    },parseIsoDay('2028-02-01'));
    expect(plan.payments).toEqual({firstCents:191,secondCents:0,totalCents:191});
    const march = computeMonthlyPlanning({
      cards:[card('a',{cutDay:30,daysToPayAfterCut:1})],
      transactions:[
        expense('m1','2028-02-28',90,{cardId:'a',paymentMethod:'credit'}),
        expense('m2','2028-03-25',80,{cardId:'a',paymentMethod:'credit'}),
      ],
      fixedPayments:[],
    },parseIsoDay('2028-03-01'));
    expect(march.payments).toEqual({firstCents:90,secondCents:80,totalCents:170});
  });

  it('no duplica cargo fijo registrado ni liquidación clasificada, ni mezcla monedas', () => {
    const plan = computeMonthlyPlanning({
      cards:[card('a')],
      transactions:[
        expense('music','2026-01-08',170,{description:'musica',cardId:'a',paymentMethod:'credit'}),
        expense('payment','2026-01-15',170,{category:'Pago de tarjeta',paymentMethod:'transfer'}),
        {...expense('usd','2026-01-01',500),currency:'USD'},
        expense('transfer-real','2026-01-16',25,{paymentMethod:'transfer',category:'Servicios'}),
      ],
      fixedPayments:[fixed()],
      currency:'MXN',
    },parseIsoDay('2026-01-01'));
    expect(plan.payments.totalCents).toBe(170);
    expect(plan.obligations.reduce((sum, event) => sum + event.amountCents,0)).toBe(195);
  });

  it('incluye pagos fijos de todos los métodos sin sumar gastos directos no recurrentes', () => {
    const ref = parseIsoDay('2026-01-01');
    const data = {
      cards: [card('a'), card('debit', {cardType:'debit'})],
      fixedPayments: [
        fixed({id:'cash', description:'Renta', paymentDay:15, amount:100, paymentMethod:'cash', cardId:undefined}),
        fixed({id:'transfer', description:'Internet', paymentDay:16, amount:200, paymentMethod:'transfer', cardId:undefined}),
        fixed({id:'debit', description:'Luz', paymentDay:31, amount:300, paymentMethod:'debit', cardId:'debit', period:'quarterly'}),
        fixed({id:'credit', description:'Seguro', paymentDay:28, amount:400, period:'bimonthly'}),
      ],
      transactions: [
        expense('paid','2026-01-15',100,{description:'Renta'}),
        expense('one-off','2026-01-10',999),
      ],
    };
    // Seguro del 28 de diciembre vence el 15 de enero; Renta ya registrada cuenta una vez.
    const january = computeMonthlyPlanning(data, ref);
    expect(january.payments).toEqual({firstCents:500,secondCents:500,totalCents:1000});
    expect(january.obligations.reduce((sum,event) => sum + event.amountCents,0)).toBe(1999);
    const february = computeMonthlyPlanning(data, parseIsoDay('2026-02-01'));
    expect(february.payments).toEqual({firstCents:100,secondCents:200,totalCents:300});
  });

  it('reparte cuatro o cinco semanas, ajusta a fin de mes y no duplica días', () => {
    const weekly = {frequency:'weekly',amountCents:25,anchorDate:'2026-01-02'} as const;
    expect(generateIncomeEvents(weekly, parseIsoDay('2026-01-01'))).toHaveLength(5);
    expect(generateIncomeEvents(weekly, parseIsoDay('2026-02-01'))).toHaveLength(4);
    const dates = generateIncomeEvents({frequency:'semimonthly',amountCents:25,firstPayDay:30,secondPayDay:'end_of_month'},parseIsoDay('2028-02-01'));
    expect(dates.map(event=>event.date)).toEqual(['2028-02-29']);
  });

  it('detecta una quincena desfinanciada aunque el mes quede en positivo', () => {
    const ref = parseIsoDay('2026-01-01');
    const plan = computeMonthlyPlanning({cards:[],transactions:[expense('first','2026-01-08',100)],fixedPayments:[]}, ref);
    expect(computeProjectedBalance(undefined, plan.obligations, ref)).toBeNull();
    expect(computeProjectedBalance({frequency:'monthly',amountCents:500,payDay:'end_of_month'},plan.obligations,ref))
      .toMatchObject({incomeCents:500,balanceCents:400,firstGapCents:100,secondGapCents:0});
  });

  it('promedia meses completos incluyendo un mes sin gastos y excluye previsiones', () => {
    const categories = computeCategoryAverages({
      cards:[], fixedPayments:[fixed({paymentMethod:'cash',cardId:undefined})],
      transactions:[
        expense('old','2025-11-01',300,{category:'Café'}),
        expense('dec','2025-12-01',150,{category:' cafe '}),
        expense('current','2026-02-01',900,{category:'Comida'}),
      ],
    },parseIsoDay('2026-02-02'));
    expect(categories).toEqual({months:3,rows:[{category:'Café',averageCents:150}]});
  });
});

it('usa el día de pago fijo para crédito directo, cuotas MSI y cargos programados', () => {
  const plan = computeMonthlyPlanning({
    cards: [card('a', { cutDay: 22, paymentDay: 15, daysToPayAfterCut: undefined })],
    transactions: [
      expense('cosas', '2025-12-20', 200, { cardId: 'a', paymentMethod: 'credit' }),
      {
        id: 'msi', type: 'expense_msi', amount: 103, description: 'MSI', currency: 'MXN',
        cardId: 'a', paymentMethod: 'credit', date: '2025-12-20', msiStartDate: '2026-01-31', msiMonths: 2,
      },
    ],
    fixedPayments: [fixed()],
  }, parseIsoDay('2026-01-01'));
  expect(plan.payments).toEqual({ firstCents: 421, secondCents: 0, totalCents: 421 });
  expect(plan.obligations.map(event => event.date)).toEqual(['2026-01-15', '2026-01-15', '2026-01-15']);
});
