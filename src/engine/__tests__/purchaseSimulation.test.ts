import { describe, expect, it } from "vitest";
import type { Card } from "@/db/schemas";
import { simulatePurchase } from "../purchaseSimulation";
import type { PlanningData } from "../planning";

const card: Card = {
  id: "card", bank: "PLATA", holderName: "Prueba", cardType: "credit",
  cutDay: 10, daysToPayAfterCut: 5, priority: 0, monthlySpendingLimit: 500,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const data: PlanningData = { cards: [card], transactions: [], fixedPayments: [], currency: "MXN" };

describe("purchase simulation", () => {
  it("uses the payment month for a credit purchase after the cut", () => {
    const result = simulatePurchase(data, {
      type: "expense", amount: 600, date: "2026-12-11", paymentMethod: "credit", cardId: card.id,
    }, { frequency: "monthly", amountCents: 1000, payDay: 1 });
    expect(result).toMatchObject({
      status: "ready", payments: [{ date: "2027-01-15", amountCents: 600 }],
      firstMonth: { month: "2027-01", budget: { exceededCents: 100 }, balance: { balanceCents: 400 } },
      firstOverBudget: { month: "2027-01" }, firstDeficit: undefined,
    });
    expect(data.transactions).toHaveLength(0);
  });

  it("uses actual installments and flags future pressure without multiplying a rounded payment", () => {
    const result = simulatePurchase({
      ...data,
      transactions: [{
        id: "next", type: "expense", amount: 50, date: "2027-02-01", currency: "MXN",
        description: "Compromiso", paymentMethod: "cash",
      }],
    }, {
      type: "expense_msi", amount: 1201, date: "2026-12-10", msiMonths: 3, msiStartDate: "2026-12-31",
      paymentMethod: "credit", cardId: card.id,
    }, { frequency: "monthly", amountCents: 430, payDay: 1 });
    expect(result).toMatchObject({
      status: "ready",
      payments: [
        { date: "2026-12-15", amountCents: 400 },
        { date: "2027-01-15", amountCents: 400 },
        { date: "2027-02-15", amountCents: 401 },
      ],
      firstMonth: { month: "2026-12", budget: { availableCents: 100 }, balance: { balanceCents: 30 } },
      firstDeficit: { month: "2027-02", balance: { balanceCents: -21 } },
    });
  });

  it("leaves unavailable budget and income unknown", () => {
    expect(simulatePurchase(data, { type: "expense", amount: 50, date: "2026-12-05", paymentMethod: "cash" }))
      .toMatchObject({
        status: "ready", firstMonth: { month: "2026-12", budget: null, balance: null },
      });
  });

  it("does not treat a card settlement or transfer between accounts as a purchase", () => {
    expect(simulatePurchase(data, {
      type: "expense", amount: 50, date: "2026-12-05", paymentMethod: "transfer", category: "  Liquidación de tarjeta ",
    })).toMatchObject({ status: "internal" });
  });
});

it("simulates a calendar-day card with no legacy offset", () => {
  const fixed = { ...card, cutDay: 22, paymentDay: 15, daysToPayAfterCut: undefined };
  const result = simulatePurchase({ ...data, cards: [fixed] }, {
    type: "expense", amount: 100, date: "2026-12-20", paymentMethod: "credit", cardId: fixed.id,
  });
  expect(result).toMatchObject({
    status: "ready", payments: [{ date: "2027-01-15", amountCents: 100 }],
    firstMonth: { month: "2027-01", budget: { spentCents: 100 } },
  });
});
