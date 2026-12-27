/**
 * Vista de la cartera — control-ingresos (Tarjetas · Mis finanzas)
 *
 * Convierte los datos vivos (tarjetas, movimientos, pagos fijos) en el
 * modelo de vista que consume la pantalla. Toda la aritmética vive en
 * `src/engine/wallet.ts`; aquí sólo se une y se ordena.
 *
 * Contrato de la referencia ejecutable (`Tarjetas-autonoma.html`) y de
 * `odd/tasks/tarjetas-mis-finanzas.md` (C1-C8).
 */
import { useMemo, useState } from "react";
import { useLiveCards } from "@/hooks/useLiveCards";
import { useLiveTransactions } from "@/hooks/useLiveTransactions";
import { useLiveFixedPayments } from "@/hooks/useLiveFixedPayments";
import { useLiveSettings } from "@/hooks/useLiveSettings";
import { useUiStore } from "@/stores/uiStore";
import {
  computeMsiPurchases,
  computeMsiTerms,
  computeNextDeadline, daysBetween, parseIsoDay, isoOf,
  referenceDate,
  type WalletMsiPurchase,
  type WalletPayment,
} from "@/engine/wallet";
import type { CashFlow } from "@/db/schemas/settings";
import type { Card, FixedPayment, Transaction } from "@/db/schemas";
import { computeMonthlyPlanning, computeCreditCycleBudget, computeReconciledPayment, cardStatements, type CardBudgetResult } from "@/engine/planning";

/** Modelo de vista de la pantalla Tarjetas. */
export interface WalletView {
  /** Moneda de la cuenta (ISO-4217). */
  currency: string;
  /** Fecha de referencia de los cálculos. */
  referenceDate: Date;
  /** Tarjetas de la cartera, en orden de prioridad. */
  cards: Card[];
  /** Compromisos mensuales y tope personal por tarjeta. */
  cardBudgets: Record<string, CardBudgetResult>;
  /** Próximos pagos con importe positivo, del más próximo al más lejano. */
  payments: WalletPayment[];
  /** Compra a meses activas de toda la cartera, de mayor a menor saldo. */
  purchases: WalletMsiPurchase[];
  /** Plazos disponibles como filtro (de mayor a menor). */
  terms: number[];
  /** Tarjeta retirada de la cartera (archivada). */
  archived: Card[];
  /** Tarjeta seleccionada. */
  selectedCardId: string | null;
}

/** Estado de la pantalla: datos, seleccionado y errores. */
export interface UseWalletViewResult {
  view: WalletView | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  /** Cambia la tarjeta seleccionada (persistido en `uiStore`). */
  selectCard: (cardId: string | null) => void;
}
export interface BuildWalletViewInput {
  cards: Card[];
  transactions: Transaction[];
  fixedPayments: FixedPayment[];
  currency: string;
  referenceDate: Date;
  selectedCardId: string | null;
  cashFlow?: CashFlow | undefined;
}

/**
 * Construye el modelo de vista de la cartera.
 *
 * La selección cae en la primera tarjeta activa por prioridad cuando la
 * seleccionada ya no está en la cartera (archivada o borrada).
 */
export function buildWalletView({
  cards,
  transactions,
  fixedPayments,
  currency,
  referenceDate: ref,
  selectedCardId, cashFlow,
}: BuildWalletViewInput): WalletView {
  cards=cards.filter(card=>!card.currency||card.currency===currency);
  const data={ cards, transactions, fixedPayments, currency, cashFlow };
  const { cardBudgets } = computeMonthlyPlanning(data, ref);
  for(const card of cards.filter(c=>c.cardType==="credit")){
    const deadline=computeNextDeadline(card,ref);
    cardBudgets[card.id]=computeCreditCycleBudget(data,card,deadline.due,ref);
  }
  const walletTransactions = transactions.filter((tx) => tx.currency === currency);
  const payments = cards.filter(c=>c.cardType==="credit").map(c=>computeReconciledPayment(data,c,ref)).filter(p=>p.totalCents>0);
  for(const entry of cardStatements(data)){
    const c=cards.find(card=>card.id===entry.cardId&&card.cardType==="credit");
    if(!c||entry.observedOn||!entry.date||entry.date>=isoOf(ref)||!(entry.amountCents??0))continue;
    const payment=computeReconciledPayment(data,c,parseIsoDay(entry.date));
    if(isoOf(payment.due)===entry.date)payments.push({...payment,daysLeft:daysBetween(ref,payment.due)});
  }
  payments.sort((a,b)=>+a.due-+b.due);
  const purchases = computeMsiPurchases(cards, walletTransactions, ref);

  const active = selectedCardId
    ? cards.find((card) => card.id === selectedCardId)
    : undefined;
  const visible = cards.filter(card=>!card.archived);
  const selected = active && !active.archived ? active : visible[0] ?? null;
  return {
    currency,
    referenceDate: ref,
    cards:visible,
    cardBudgets,
    payments,
    purchases,
    terms: computeMsiTerms(purchases),
    archived:cards.filter(c=>c.archived),
    selectedCardId: selected?.id ?? null,
  };
}

/**
 * Datos vivos de la cartera. Los hooks `useLive*` no exponen errores,
 * así que el canal de error es el try/catch del cómputo más un `retry`
 * que vuelve a lanzar el cálculo.
 */
export function useWalletView(): UseWalletViewResult {
  const [attempt, setAttempt] = useState(0);
  const cards = useLiveCards();
  const transactions = useLiveTransactions();
  const fixedPayments = useLiveFixedPayments();
  const settings = useLiveSettings();
  const selectedCardId = useUiStore((s) => s.selectedCardId);
  const setSelectedCardId = useUiStore((s) => s.setSelectedCardId);

  const result = useMemo(() => {
    // `attempt` se lee a propósito: el botón "Reintentar" lo incrementa
    // para volver a ejecutar este cálculo (puro y estable) después de
    // un fallo.
    void attempt;
    if (
      cards === undefined ||
      transactions === undefined ||
      fixedPayments === undefined ||
      settings === undefined
    ) {
      return { status: "loading" } as const;
    }
    try {
      const ref = referenceDate();
      const built = buildWalletView({
        cards,
        transactions,
        fixedPayments,
        currency: settings.currency,
        cashFlow:settings.cashFlow,
        referenceDate: ref,
        selectedCardId,
      });
      return {
        status: "ready",
        view: {
          ...built,
        },
      } as const;
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause
            : new Error("No se pudo leer la cartera guardada.", { cause }),
      } as const;
    }
  }, [cards, transactions, fixedPayments, settings, selectedCardId, attempt]);

  const retry = useMemo(() => () => setAttempt((prev) => prev + 1), []);

  return {
    view: result.status === "ready" ? result.view : null,
    isLoading: result.status === "loading",
    error: result.status === "error" ? result.error : null,
    retry,
    selectCard: setSelectedCardId,
  };
}
