/**
 * NewTransaction — control-ingresos (redesign, T7)
 *
 * Full-screen "Nueva transacción" entry (prototype `#entry-screen`,
 * REDESIGN §Fase 2 punto 9). Mounted at `/transactions/new` OUTSIDE the
 * AppShell on purpose: the prototype hides the floating nav on this
 * screen (`body[data-page=nueva-transaccion] .mobile-nav { display:none }`),
 * so the route lives as a sibling of the shell route in the router.
 *
 * The page owns only the chrome (close button and shared title)
 * and the loading skeleton; the form itself is the shared
 * `TransactionForm` and persistence goes through `useTransactionSubmit`
 * — the exact same path as the Movimientos edit sheet.
 */
import { useLocation, useNavigate } from "react-router";
import { X } from "lucide-react";
import { ScreenHeader } from "@/components/ui/design/ScreenHeader";
import { IconButton } from "@/components/ui/design/IconButton";
import {
  TransactionForm,
  TransactionFormSkeleton,
  collectCategories,
  useTransactionSubmit,
  type TransactionFormValues_Output,
} from "@/features/transactions";
import { useLiveFixedPayments } from "@/hooks/useLiveFixedPayments";
import { useLiveCards } from "@/hooks/useLiveCards";
import { useLiveSettings } from "@/hooks/useLiveSettings";
import { useLiveTransactions } from "@/hooks/useLiveTransactions";

export function NewTransaction(): React.JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const cards = useLiveCards();
  const settings = useLiveSettings();
  const transactions = useLiveTransactions();
  const fixedPayments = useLiveFixedPayments();
  const { createTransaction } = useTransactionSubmit(
    settings?.currency ?? "MXN",
  );

  const currency = settings?.currency ?? "MXN";
  const ready =
    settings !== undefined && cards !== undefined && transactions !== undefined;

  function goBack(): void {
    // Direct loads (fresh tab) have no history to go back to; fall back
    // to the movements screen instead of leaving the app.
    if (location.key === "default") {
      navigate("/transactions", { replace: true });
    } else {
      navigate(-1);
    }
  }

  async function handleCreate(
    values: TransactionFormValues_Output,
  ): Promise<void> {
    await createTransaction(values);
    if (location.state?.returnToTour === true && location.key !== "default") {
      goBack();
      return;
    }
    const params = new URLSearchParams({ from: values.date, to: values.date });
    navigate(`/transactions?${params}`, { replace: true, state: { movementSaved: true } });
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-body">
      <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col gap-4 px-(--page-gutter) pb-[max(24px,env(safe-area-inset-bottom))] pt-(--page-top)">
        <ScreenHeader
          title="Nueva transacción"
          right={<IconButton icon={<X className="size-5" strokeWidth={2} aria-hidden />} aria-label="Cerrar" onClick={goBack} />}
        />

        {ready ? (
          <TransactionForm
            currency={currency}
            incomeSchedule={settings.incomeSchedule}
            cashFlow={settings.cashFlow}
            cards={cards}
            suggestedCategories={collectCategories(transactions)}
            onSubmit={handleCreate}
            simulation={fixedPayments ? {
              data: { cards, transactions, fixedPayments, currency, cashFlow:settings.cashFlow },
              income: settings.incomeSchedule,
            } : undefined}
          />
        ) : (
          <TransactionFormSkeleton />
        )}
      </main>
    </div>
  );
}
