import { describe, expect, it } from "vitest";
import type { Card, FixedPayment, Transaction } from "@/db/schemas";
import {
  formatDayAndMonth,
  formatShortDay,
  toIsoDateString,
  utcDateToLocal,
} from "@/lib/date/format";
import { computeDashboardSummary } from "./computeDashboardSummary";

const today = new Date(2026, 10, 20); // 20 de noviembre de 2026

const settings = {
  monthlyLimit: 2_500_000, // $25,000.00
  currency: "MXN",
};

const cards: Card[] = [
  {
    id: "card-1",
    bank: "PLATA",
    holderName: "Usuario",
    cardType: "credit",
    cutDay: 17,
    daysToPayAfterCut: 5,
    creditLimit: 1_000_000,
    priority: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "card-2",
    bank: "Mercado Pago",
    holderName: "Usuario",
    cardType: "credit",
    cutDay: 5,
    daysToPayAfterCut: 5,
    creditLimit: 500_000,
    priority: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "card-3",
    bank: "Débito BBVA",
    holderName: "Usuario",
    cardType: "debit",
    priority: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const transactions: Transaction[] = [
  {
    id: "tx-1",
    type: "expense",
    amount: 100_000, // $1,000.00
    currency: "MXN",
    description: "Cena Adobe Pizza",
    date: "2026-11-05",
    category: "Comida",
    paymentMethod: "credit",
    cardId: "card-1",
  },
  {
    id: "tx-2",
    type: "income",
    amount: 50_000,
    currency: "MXN",
    description: "Reembolso",
    date: "2026-11-10",
    paymentMethod: "transfer",
  },
  {
    id: "tx-3",
    type: "expense_msi",
    amount: 240_000, // $2,400.00 a 12 meses
    currency: "MXN",
    description: "Televisión",
    date: "2026-09-01",
    category: "Hogar",
    paymentMethod: "credit",
    cardId: "card-2",
    msiMonths: 12,
    msiStartDate: "2026-09-01",
  },
];

const fixedPayments: FixedPayment[] = [
  {
    id: "fp-1",
    amount: 770_000,
    description: "Renta",
    paymentDay: 1,
    period: "monthly",
    paymentMethod: "debit",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "fp-2",
    amount: 300_000,
    description: "Gasolina",
    paymentDay: 5,
    period: "monthly",
    paymentMethod: "cash",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "fp-3",
    amount: 50_000,
    description: "iCloud",
    paymentDay: 10,
    period: "monthly",
    paymentMethod: "debit",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "fp-4",
    amount: 50_000,
    description: "Apple Music",
    paymentDay: 10,
    period: "monthly",
    paymentMethod: "debit",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const data = { transactions, cards, fixedPayments, settings };

describe("computeDashboardSummary", () => {
  it("separates card budget, fortnight dues and direct commitments in the balance", () => {
    const summary = computeDashboardSummary({
      ...data,
      cards: [{...cards[0]!, monthlySpendingLimit:400_000}, ...cards.slice(1)],
      settings:{...settings, incomeSchedule:{frequency:"monthly",amountCents:1_500_000,payDay:15}},
    }, "current", {today});
    expect(summary.activeCards[0]?.budget.availableCents).toBe(300_000);
    expect(summary.payments).toEqual({firstCents:1_190_000,secondCents:100_000,totalCents:1_290_000});
    expect(summary.balance?.obligationsCents).toBe(1_290_000);
    expect(summary.balance?.balanceCents).toBe(260_000);
  });

  it.each([
    ["current", new Date(2026, 11, 6)],
    ["current", new Date(2026, 10, 30)],
  ] as const)("pairs the December payment with its November cut (%s)", (month, date) => {
    const plata = { ...cards[0]!, cutDay: 22, paymentDay: 20, daysToPayAfterCut: undefined };
    const summary = computeDashboardSummary({ ...data, cards: [plata] }, month, { today: date });
    expect(summary.activeCards[0]).toMatchObject({
      cutDate: new Date("2026-11-22T00:00:00.000Z"),
      paymentDate: new Date("2026-12-20T00:00:00.000Z"),
    });
  });

  it("selects the nearest upcoming card payment within 5 days as urgent", () => {
    const summary = computeDashboardSummary(data, "current", { today });
    expect(summary.urgentPayment).toMatchObject({bank:"PLATA", daysUntil:2, amountCents:100_000});
  });

  it("conserva el próximo vencimiento al cruzar de diciembre a enero", () => {
    const yearEndData = {
      ...data,
      cards: [{ ...cards[0]!, cutDay: 28, daysToPayAfterCut: 5 }],
      transactions: [{
        ...transactions[0]!,
        date: "2026-12-23",
      }],
      fixedPayments: [],
    };
    for (const month of ["current", "next"] as const) {
      const summary = computeDashboardSummary(yearEndData, month, { today: new Date(2026, 11, 31) });
      expect(summary.urgentPayment).toMatchObject({
        bank: "PLATA",
        daysUntil: 2,
        amountCents: 100_000,
        paymentDate: new Date("2027-01-02T00:00:00.000Z"),
      });
    }
  });

  it("filters archived cards from the carousel without dropping their dues", () => {
    const summary = computeDashboardSummary({...data,cards:[{...cards[0]!,archived:true},...cards.slice(1)]}, "current", {today});
    expect(summary.activeCards.map(({card})=>card.bank)).toEqual(["Mercado Pago","Débito BBVA"]);
    expect(summary.payments.totalCents).toBe(1_290_000);
    expect(summary.urgentPayment).toMatchObject({bank:"PLATA",amountCents:100_000});
  });

  it("summarises MSI debt by tenure and computes percent relative to the largest", () => {
    const summary = computeDashboardSummary(data, "current", { today });
    expect(summary.msiActiveCount).toBe(1);
    expect(summary.msiGroups).toHaveLength(1);
    expect(summary.msiGroups[0]!.tenure).toBe(12);
    expect(summary.msiGroups[0]!.totalDebt).toBe(200_000); // 10 meses restantes × $200
    expect(summary.msiGroups[0]!.percent).toBe(100);
  });

  it("returns the three most recent transactions with account and category info", () => {
    const summary = computeDashboardSummary(data, "current", { today });
    expect(summary.recentTransactions).toHaveLength(3);
    const [first] = summary.recentTransactions;
    expect(first).toBeDefined();
    expect(first!.description).toBe("Reembolso");
    expect(first!.sign).toBe("positive");
    expect(first!.accountName).toBe("Transferencia");
  });

  it("switches ref date and labels when next month is selected", () => {
    const summary = computeDashboardSummary(data, "next", { today });
    expect(summary.selectedMonth).toBe("next");
    expect(summary.monthLabel).toBe("Diciembre");
    expect(summary.isCurrentMonth).toBe(false);
  });
});

describe("computeDashboardSummary — fechas del motor (convención UTC)", () => {
  // Noon UTC keeps the engine's UTC calendar day (Nov 20) identical in any
  // runner timezone — the same convention documented in computeCardAccount.
  const todayNoonUtc = new Date("2026-11-20T12:00:00Z");

  const tzCards: Card[] = [
    {
      id: "card-1",
      bank: "PLATA",
      holderName: "Usuario",
      cardType: "credit",
      cutDay: 17,
      daysToPayAfterCut: 5,
      creditLimit: 1_000_000,
      priority: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "card-2",
      bank: "Mercado Pago",
      holderName: "Usuario",
      cardType: "credit",
      cutDay: 5,
      daysToPayAfterCut: 5,
      creditLimit: 500_000,
      priority: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ];

  const tzTransactions: Transaction[] = [
    {
      id: "tx-1",
      type: "expense",
      amount: 100_000,
      currency: "MXN",
      description: "Sábado de compra",
      date: "2026-11-17",
      category: "Comida",
      paymentMethod: "credit",
      cardId: "card-1",
    },
    {
      id: "tx-2",
      type: "expense",
      amount: 50_000,
      currency: "MXN",
      description: "Gas del mes",
      date: "2026-11-06",
      category: "Hogar",
      paymentMethod: "credit",
      cardId: "card-2",
    },
    {id:"today",type:"expense",paymentMethod:"cash",date:"2026-11-20",description:"Compra",amount:100,currency:"MXN"},
  ];

  const tzData = {
    transactions: tzTransactions,
    cards: tzCards,
    fixedPayments: [] as FixedPayment[],
    settings: { monthlyLimit: 2_500_000, currency: "MXN" },
  };

  it("keeps card payment dates in the engine UTC convention (2026-11-22T00:00:00.000Z)", () => {
    const summary = computeDashboardSummary(tzData, "current", {
      today: todayNoonUtc,
    });
    const plata = summary.urgentPayment;
    expect(plata?.paymentDate.toISOString()).toBe("2026-11-22T00:00:00.000Z");
    expect(plata?.daysUntil).toBe(2);
  });

  it("renders the engine's calendar day when the display edge converts with utcDateToLocal", () => {
    const summary = computeDashboardSummary(tzData, "current", {
      today: todayNoonUtc,
    });
    const plata = summary.urgentPayment;
    expect(formatDayAndMonth(utcDateToLocal(plata!.paymentDate))).toBe(
      "22 de noviembre",
    );
  });

  it("builds recent transaction dates as local calendar days, not UTC midnight", () => {
    const summary = computeDashboardSummary(tzData, "current", {
      today: todayNoonUtc,
    });
    const recent = summary.recentTransactions.find((r) => r.id === "today");
    // "2026-11-20" must display as 20 nov in any timezone (UTC-6 bug: 19 nov).
    expect(formatShortDay(recent!.date)).toBe("20 nov");
    expect(toIsoDateString(recent!.date)).toBe("2026-11-20");
  });
});
