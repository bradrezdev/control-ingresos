import {render,screen,within} from "@testing-library/react";
import {MemoryRouter} from "react-router";
import {describe,it,expect,vi} from "vitest";
import {CashFlowSection} from "./CashFlowSection";
import type {Transaction} from "@/db/schemas";
import type {Settings} from "@/db/schemas/settings";

const state=vi.hoisted(()=>({transactions:[] as Transaction[],settings:{id:"singleton",currency:"MXN",monthlyLimit:0,updatedAt:"2026-12-01T00:00:00.000Z"} as Settings}));
vi.mock("@/hooks/useLiveCards",()=>({useLiveCards:()=>[]}));
vi.mock("@/hooks/useLiveFixedPayments",()=>({useLiveFixedPayments:()=>[]}));
vi.mock("@/hooks/useLiveTransactions",()=>({useLiveTransactions:()=>state.transactions}));
vi.mock("@/hooks/useLiveSettings",()=>({useLiveSettings:()=>state.settings}));

describe("Calendario de pagos",()=>{
  it("es consultable sin saldo y refleja cambios del historial sin botón de registro paralelo",()=>{
    state.transactions=[{id:"one",type:"expense",currency:"MXN",description:"Compra nueva",date:"2027-01-03",amount:12345,paymentMethod:"cash"}];
    const page=()=> <MemoryRouter><CashFlowSection date={new Date(2027,0,1)}/></MemoryRouter>;
    const {rerender}=render(page());
    expect(screen.getByText("Calendario de pagos")).toBeVisible();
    expect(screen.queryByRole("button",{name:/^Pago$/})).not.toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("Compra nueva")).toBeVisible();
    state.transactions=[{...state.transactions[0]!,description:"Compra editada",amount:9876}];
    rerender(page());
    expect(screen.getByText("Compra editada")).toBeVisible();
    expect(screen.queryByText("Compra nueva")).not.toBeInTheDocument();
    state.transactions=[];
    rerender(page());
    expect(screen.queryByText("Compra editada")).not.toBeInTheDocument();
  });
});
