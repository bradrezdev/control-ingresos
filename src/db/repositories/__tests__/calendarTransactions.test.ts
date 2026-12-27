import {describe,it,expect,beforeEach} from "vitest";
import "fake-indexeddb/auto";
import {db} from "@/db/database";
import {transactionsRepo,settingsRepo} from "@/db/repositories";
import {computeCashFlow,computePaymentCalendar} from "@/engine/cashFlow";

describe("Registro único de movimientos y saldo de referencia",()=>{
  beforeEach(async()=>{
    await db.transactions.clear();
    await db.settings.clear();
  });
  it("reconoce los nuevos movimientos del día sin volver a cobrar los incluidos en un respaldo antiguo",async()=>{
    const date="2027-01-05";
    const input={type:"expense" as const,description:"Comida",paymentMethod:"cash" as const,amount:500,currency:"MXN",date};
    const included=await transactionsRepo.create(input);
    await settingsRepo.update({cashFlow:{entries:[],snapshot:{date,currency:"MXN",amountCents:100000}}});
    const newExpense=await transactionsRepo.create({...input,description:"Gasolina",amount:1000});
    const flow=(await settingsRepo.get())!.cashFlow!;
    expect(flow.snapshot!.includedTransactionIds).toEqual([included.id]);
    const source={cards:[],fixedPayments:[],currency:"MXN",transactions:await transactionsRepo.list()};
    expect(computePaymentCalendar(source,undefined,flow,"2027-01",1)).toHaveLength(2);
    expect(computeCashFlow(source,undefined,flow,"2027-01",1)!.closingCents).toBe(99000);
    await transactionsRepo.update(newExpense.id,{amount:2000});
    expect(computeCashFlow({...source,transactions:await transactionsRepo.list()},undefined,flow,"2027-01",1)!.closingCents).toBe(98000);
    await transactionsRepo.delete(newExpense.id);
    expect(computeCashFlow({...source,transactions:await transactionsRepo.list()},undefined,flow,"2027-01",1)!.closingCents).toBe(100000);
  });
});

it("suma compras nuevas del mismo día a un saldo de tarjeta observado, sin repetir compras incluidas",async()=>{
  await db.transactions.clear();await db.settings.clear();
  const card={id:"11111111-1111-4111-8111-111111111111",bank:"Prueba",cardType:"credit" as const,holderName:"Prueba",cutDay:13,paymentDay:2,priority:0,createdAt:"2026-12-01T00:00:00Z",updatedAt:"2026-12-01T00:00:00Z"};
  const input={type:"expense" as const,description:"Compra incluida",currency:"MXN",date:"2026-12-27",amount:4000,paymentMethod:"credit" as const,cardId:card.id};
  const included=await transactionsRepo.create(input);
  await settingsRepo.update({cashFlow:{entries:[{id:"statement",kind:"card",cardId:card.id,label:card.bank,observedOn:input.date,month:"2027-02",half:1,date:"2027-02-02",amountCents:4000,currency:"MXN"}]}});
  await transactionsRepo.create({...input,description:"Compra posterior",amount:3000});
  const flow=(await settingsRepo.get())!.cashFlow!;
  expect(flow.entries[0]?.includedTransactionIds).toEqual([included.id]);
  const rows=computePaymentCalendar({cards:[card],currency:"MXN",transactions:await transactionsRepo.list(),fixedPayments:[]},undefined,flow,"2027-02",1);
  expect(rows).toMatchObject([{label:card.bank,amountCents:7000}]);
});
