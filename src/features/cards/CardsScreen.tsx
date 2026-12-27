import { MoreHorizontal, Plus, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router";
import {
  IconButton,
  PaperCard,
  ScreenHeader,
  SectionHeading,
} from "@/components/ui/design";
import { computeNextDeadline } from "@/engine/wallet";
import { cn } from "@/lib/cn";
import { CardPlastic } from "./CardPlastic";
import { CardCarousel } from "./CardCarousel";
import { CardBudget } from "./CardBudget";
import { CardDates } from "./CardDates";
import { DueAlert } from "./DueAlert";
import { MsiPurchasesPreview } from "./MsiPurchasesPreview";
import { UpcomingPayments } from "./UpcomingPayments";
import { WalletFooter } from "./WalletFooter";
import type { WalletPayment } from "@/engine/wallet";
import type { WalletView } from "./wallet";

export interface CardsScreenProps {
  view: WalletView;
  onCreate: () => void;
  onSelectCard: (cardId: string) => void;
  onOpenEdit: (cardId: string) => void;
  onOpenPayment: (payment: WalletPayment) => void;
  onOpenCard: (cardId: string) => void;
  onOpenMenu: (cardId: string) => void;
  onOpenReorder: () => void;
  onOpenArchived: () => void;
  onOpenAllPurchases: () => void;
}

/**
 * Acceso a Ajustes. La referencia usa el pictograma de filtros, no el
 * engranaje: son dos controles de 44 px separados por 8 px.
 */
function AjustesButton(): React.JSX.Element {
  return (
    <Link
      to="/settings"
      aria-label="Ajustes"
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
        "bg-surface text-primary",
        "transition-colors duration-fast ease-out-soft",
        "hover:bg-day",
      )}
    >
      <SlidersHorizontal className="size-5" aria-hidden strokeWidth={2} />
    </Link>
  );
}

export function CardsScreen({
  view,
  onCreate,
  onSelectCard,
  onOpenEdit,
  onOpenPayment,
  onOpenCard,
  onOpenMenu,
  onOpenReorder,
  onOpenArchived,
  onOpenAllPurchases,
}: CardsScreenProps): React.JSX.Element {
  const alert = view.payments.find((payment) => payment.daysLeft <= 5) ?? null;
  const surface = "min-w-0 border border-border-subtle p-4 sm:p-5";

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <ScreenHeader
        title="Tarjetas"
        right={
          <div className="flex items-center gap-2">
            <IconButton
              icon={<Plus className="size-5" strokeWidth={2} aria-hidden />}
              aria-label="Nueva tarjeta"
              onClick={onCreate}
            />
            <AjustesButton />
          </div>
        }
      />

      <section className="min-w-0">
        <SectionHeading
          title="Mi cartera"
          action={
            view.cards.length > 1 ? (
              <button
                type="button"
                onClick={onOpenReorder}
                className="inline-flex min-h-11 items-center text-aux font-semibold text-primary"
              >
                Reordenar
              </button>
            ) : null
          }
        />

        {view.cards.length === 0 ? (
          <>
            <p className="mt-1 text-aux text-muted">
              Aún no tienes tarjetas registradas.
            </p>
            <button
              type="button"
              onClick={onCreate}
              className="mt-2 inline-flex min-h-11 items-center text-aux font-semibold text-primary"
            >
              Agregar tarjeta
            </button>
          </>
        ) : (
          <>
            <p className="text-xs text-muted">
              Próximo vencimiento de cada tarjeta
            </p>
            <div className="mt-1">
              <CardCarousel
                label="Tarjetas de mi cartera"
                variant="wallet"
                selectedId={view.selectedCardId}
                onSelect={onSelectCard}
                items={view.cards.map((card) => {
                  const budget = view.cardBudgets[card.id];
                  const credit = card.cardType === "credit";
                  const deadline = credit ? computeNextDeadline(card, view.referenceDate) : null;
                  return {
                    id: card.id,
                    content: (
                      <PaperCard as="article" className="h-full min-w-0 border border-border-subtle p-3 sm:p-4">
                        <CardPlastic
                          card={card}
                          typeLabel={credit ? "Crédito" : "Débito"}
                          onOpenDetail={() => onOpenCard(card.id)}
                        />
                        <div className="mt-4">
                          {budget ? (
                            <CardBudget
                              budget={budget}
                              currency={view.currency}
                              spendingLabel={credit ? budget.confirmed?"Pago confirmado":"Registrado en el ciclo" : "Gastado este mes"}
                            />
                          ) : null}
                          {budget?.limitCents === null ? (
                            <button
                              type="button"
                              onClick={() => onOpenEdit(card.id)}
                              className="inline-flex min-h-11 items-center text-aux font-semibold text-primary"
                            >
                              Configurar presupuesto
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-3 flex items-end justify-end gap-3 border-t border-border-subtle pt-2">
                          {deadline ? <div className="min-w-0 flex-1"><CardDates cut={deadline.cut} due={deadline.due} />
                            <Link to={`/cards?sheet=reconcile&id=${card.id}&due=${deadline.due.toISOString().slice(0,10)}`} className="inline-flex min-h-11 items-center text-aux font-semibold text-primary">Conciliar saldo</Link></div> : null}
                          <button
                            type="button"
                            onClick={() => onOpenMenu(card.id)}
                            aria-label={`Opciones de ${card.bank}`}
                            className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors duration-fast hover:bg-day"
                          >
                            <MoreHorizontal className="size-5" strokeWidth={2} aria-hidden />
                          </button>
                        </div>
                      </PaperCard>
                    ),
                  };
                })}
              />
            </div>
          </>
        )}
      </section>

      {alert ? (
        <DueAlert
          payment={alert}
          currency={view.currency}
          onOpen={() => onOpenPayment(alert)}
        />
      ) : null}

      {view.cards.length > 0 || view.payments.length>0 || view.purchases.length>0 ? (
        <>
          <PaperCard className={surface}>
            <SectionHeading title="Próximos pagos" />
            <div className="mt-2">
              <UpcomingPayments
                payments={view.payments}
                currency={view.currency}
                onOpen={onOpenPayment}
              />
            </div>
          </PaperCard>

          <PaperCard className={surface}>
            <SectionHeading
              title="Compras a meses"
              action={
                view.purchases.length > 0 ? (
                  <button
                    type="button"
                    onClick={onOpenAllPurchases}
                    className="inline-flex min-h-11 items-center text-aux font-semibold text-primary"
                  >
                    Ver todas
                  </button>
                ) : null
              }
            />
            <div className="mt-2">
              <MsiPurchasesPreview
                purchases={view.purchases.slice(0, 3)}
                cards={view.cards}
                currency={view.currency}
              />
            </div>
          </PaperCard>
        </>
      ) : null}

      <WalletFooter
        currency={view.currency}
        referenceDate={view.referenceDate}
        archivedCount={view.archived.length}
        onOpenArchived={onOpenArchived}
      />
    </div>
  );
}
