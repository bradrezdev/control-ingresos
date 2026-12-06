/**
 * CardsScreen — control-ingresos (Tarjetas · Mis finanzas)
 *
 * Pruebas de la pantalla con el modelo de vista ya construido: la
 * aritmética vive en `src/engine/wallet.ts` y aquí se comprueba el
 * orden de las secciones, el texto visible y las acciones.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { CardsScreen } from "./CardsScreen";
import type { WalletView } from "./wallet";
import type { WalletPayment } from "@/engine/wallet";
import type { Card } from "@/db/schemas";

const PLATA: Card = {
  id: "11111111-1111-4111-8111-111111111111",
  bank: "PLATA",
  holderName: "Bryan Nuñez",
  cardType: "credit",
  cutDay: 22,
  daysToPayAfterCut: 31,
  creditLimit: 2_550_000,
  priority: 0,
  skin: "silver",
  archived: false,
  createdAt: "2026-01-01T12:00:00.000Z",
  updatedAt: "2026-01-01T12:00:00.000Z",
};

const STORI: Card = {
  ...PLATA,
  id: "33333333-3333-4333-8333-333333333333",
  bank: "Stori",
  cutDay: 13,
  daysToPayAfterCut: 22,
  creditLimit: 1_200_000,
  priority: 1,
  skin: "forest",
};

const REF = new Date("2026-11-20T00:00:00.000Z");

function buildView(overrides: Partial<WalletView> = {}): WalletView {
  return {
    currency: "MXN",
    referenceDate: REF,
    cards: [PLATA, STORI],
    cardBudgets: {
      [PLATA.id]: { limitCents: 500_000, spentCents: 45_826, availableCents: 454_174, exceededCents: 0, percent: 9.1652 },
      [STORI.id]: { limitCents: null, spentCents: 0, availableCents: null, exceededCents: 0, percent: null },
    },
    payments: [
      {
        card: PLATA,
        cut: new Date("2026-10-22T00:00:00.000Z"),
        due: new Date("2026-11-22T00:00:00.000Z"),
        daysLeft: 2,
        installments: [],
        purchases: [],
        fixed: [],
        totalCents: 45_826,
      },
    ],
    purchases: [
      {
        id: "p1",
        cardId: PLATA.id,
        cardName: "PLATA",
        description: "Galaxy S26 Papá",
        term: 24,
        installmentsLeft: 19,
        remainingCents: 1_410_104,
        monthlyCents: 74_200,
      },
    ],
    terms: [24],
    archived: [],
    selectedCardId: PLATA.id,
    ...overrides,
  };
}

type ScreenHandlers = Partial<{
  onCreate: () => void;
  onSelectCard: (cardId: string) => void;
  onOpenEdit: (cardId: string) => void;
  onOpenPayment: (payment: WalletPayment) => void;
  onOpenCard: (cardId: string) => void;
  onOpenMenu: (cardId: string) => void;
  onOpenReorder: () => void;
  onOpenArchived: () => void;
  onOpenAllPurchases: () => void;
}>;

function renderScreen(view: WalletView, handlers: ScreenHandlers = {}) {
  const props = {
    view,
    onCreate: vi.fn(),
    onSelectCard: vi.fn(),
    onOpenEdit: vi.fn(),
    onOpenPayment: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenMenu: vi.fn(),
    onOpenReorder: vi.fn(),
    onOpenArchived: vi.fn(),
    onOpenAllPurchases: vi.fn(),
    ...handlers,
  };

  return {
    props,
    ...render(
      <MemoryRouter>
        <CardsScreen {...props} />
      </MemoryRouter>,
    ),
  };
}

describe("CardsScreen", () => {
  it("muestra las secciones en el orden de la referencia", () => {
    renderScreen(buildView());

    const headings = screen
      .getAllByRole("heading")
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Tarjetas",
      "Mi cartera",
      "Próximos pagos",
      "Compras a meses",
    ]);
  });

  it("abre la ficha de la tarjeta desde el plástico", async () => {
    const user = userEvent.setup();
    const { props } = renderScreen(buildView());

    await user.click(screen.getByRole("button", { name: /Ver detalle de PLATA/ }));

    expect(props.onOpenCard).toHaveBeenCalledWith(PLATA.id);
  });

  it("muestra Mi cartera antes de las alertas y elimina el crédito global", () => {
    renderScreen(buildView());
    const wallet = screen.getByRole("heading", { name: "Mi cartera" });
    const alert = screen.getByRole("button", { name: /PLATA · En 2 días/ });
    expect(wallet.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Crédito disponible estimado")).not.toBeInTheDocument();
  });

  it("permite ir a la siguiente tarjeta por teclado sin cambiar los próximos pagos", async () => {
    const user = userEvent.setup();
    const { props } = renderScreen(buildView());

    screen.getByRole("region", { name: "Tarjetas de mi cartera" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(props.onSelectCard).toHaveBeenCalledWith(STORI.id);
    expect(screen.getByRole("button", { name: /PLATA · En 2 días/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Opciones de Stori" }));
    expect(props.onOpenMenu).toHaveBeenCalledWith(STORI.id);
  });

  it("muestra el corte que corresponde al pago en la cartera", () => {
    const plata = { ...PLATA, paymentDay: 20, daysToPayAfterCut: undefined };
    renderScreen(buildView({ cards: [plata], payments: [], referenceDate: new Date("2026-12-06") }));
    const portfolio = screen.getByRole("region", { name: "Tarjetas de mi cartera" });
    const cut = within(portfolio).getByText("Corte del pago");
    const payment = within(portfolio).getByText("Próximo pago");
    expect(cut.nextElementSibling).toHaveTextContent(/^22 nov$/i);
    expect(payment.nextElementSibling).toHaveTextContent(/^20 dic$/i);
  });

  it("no muestra corte o pago ficticios en débito y permite configurar el presupuesto", async () => {
    const user = userEvent.setup();
    const debit: Card = { ...STORI, cardType: "debit", cutDay: undefined, daysToPayAfterCut: undefined, creditLimit: undefined };
    const { props } = renderScreen(buildView({ cards: [debit], selectedCardId: debit.id }));
    const portfolio = screen.getByRole("region", { name: "Tarjetas de mi cartera" });

    expect(within(portfolio).queryByText("Corte del pago")).not.toBeInTheDocument();
    expect(within(portfolio).queryByText("Próximo pago")).not.toBeInTheDocument();
    await user.click(within(portfolio).getByRole("button", { name: "Configurar presupuesto" }));
    expect(props.onOpenEdit).toHaveBeenCalledWith(debit.id);
  });

  it("ofrecee reordenar sólo con dos o más tarjetas", () => {
    const { unmount } = renderScreen(buildView());
    expect(screen.getByRole("button", { name: "Reordenar" })).toBeInTheDocument();
    unmount();

    renderScreen(
      buildView({ cards: [PLATA] }),
    );
    expect(screen.queryByRole("button", { name: "Reordenar" })).toBeNull();
  });

  it("muestra el estado vacío de la cartera", () => {
    renderScreen(
      buildView({
        cards: [],
        cardBudgets: {},
        payments: [],
        purchases: [],
        selectedCardId: null,
      }),
    );

    expect(
      screen.getByText("Aún no tienes tarjetas registradas."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar tarjeta" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Próximos pagos" })).toBeNull();
  });

  it("abre el desglose del próximo pago desde la cápsula ámbar", async () => {
    const user = userEvent.setup();
    const { props } = renderScreen(buildView());

    await user.click(screen.getByRole("button", { name: /PLATA · En 2 días/ }));

    expect(props.onOpenPayment).toHaveBeenCalled();
  });

  it("ofrece ver todas las compras", () => {
    const purchases = Array.from({ length: 4 }, (_, index) => ({
      id: `p${index}`,
      cardId: PLATA.id,
      cardName: "PLATA",
      description: `Compra ${index + 1}`,
      term: 12,
      installmentsLeft: 6,
      remainingCents: 100_000,
      monthlyCents: 10_000,
    }));

    renderScreen(buildView({ purchases }));
    expect(screen.getByRole("button", { name: "Ver todas" })).toBeInTheDocument();
  });

  it("no muestra el enlace de compras cuando no hay compras", () => {
    renderScreen(buildView({ purchases: [] }));
    expect(screen.queryByRole("button", { name: "Ver todas" })).toBeNull();
  });

  it("muestra los mensajes vacíos de pagos y compras a meses", () => {
    renderScreen(buildView({ payments: [], purchases: [] }));

    expect(screen.getByText("Sin pagos previstos.")).toBeInTheDocument();
    expect(screen.getByText("Sin compras a meses activas.")).toBeInTheDocument();
  });
});
