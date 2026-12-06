/**
 * NewTransaction page + navigation — control-ingresos (T7)
 *
 * S9: the entry screen mounts at `/transactions/new` OUTSIDE the AppShell
 * (no floating nav, close button + centered title). The shell's "+" goes
 * to that route. A save opens the recorded date in Movimientos unless
 * launched by the guided tour, which resumes at the previous screen.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { NewTransaction } from "@/pages/NewTransaction";
import { AppShell } from "@/components/layout/AppShell";
import { db } from "@/db/database";
import { cardsRepo, transactionsRepo, settingsRepo } from "@/db/repositories";

const MOVEMENTS_MARKER = "Destino movimientos";

function MovementsDestination() {
  const location = useLocation();
  return <div>{MOVEMENTS_MARKER}<span>{location.search}</span>
    {location.state?.movementSaved === true ? <p role="status">Movimiento guardado.</p> : null}
  </div>;
}

function renderAt(path: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/transactions/new" element={<NewTransaction />} />
        <Route path="/transactions" element={<MovementsDestination />} />
        <Route path="/tour" element={<Link to="/transactions/new" state={{ returnToTour: true }}>Registrar en recorrido</Link>} />
        <Route path="/" element={<AppShell><div>Inicio</div></AppShell>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("NewTransaction page", () => {
  beforeEach(async () => {
    await db.cards.clear();
    await db.fixedPayments.clear();
    await db.transactions.clear();
    await db.settings.clear();
    await settingsRepo.update({ monthlyLimit: 100_000, currency: "MXN" });
  });

  it("mounts at /transactions/new outside the shell", async () => {
    renderAt("/transactions/new");

    // El chrome aparece de inmediato; el formulario llega tras los
    // queries vivos (antes: esqueleto).
    expect(
      screen.getByRole("heading", { name: "Nueva transacción" }),
    ).toBeInTheDocument();
    // Fuera del AppShell: sin barra de navegación flotante.
    expect(
      screen.queryByRole("navigation", { name: "Navegación principal" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Guardar movimiento" }),
      ).toBeDisabled();
    });
    expect(screen.getByText("Falta el monto")).toBeInTheDocument();
  });

  it("the shell's + button navigates to /transactions/new", async () => {
    renderAt("/");
    const user = userEvent.setup();

    await user.click(screen.getByRole("link", { name: "Nueva transacción" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Nueva transacción" }),
      ).toBeInTheDocument();
    });
  });

  it("creates the transaction from Home and opens the recorded day with confirmation", async () => {
    renderAt("/");
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "Nueva transacción" }));
    await user.type(await screen.findByLabelText("Monto"), "250");
    await user.type(screen.getByLabelText("Descripción"), "Súper");
    fireEvent.change(screen.getByLabelText("Fecha del movimiento"), { target: { value: "2026-11-08" } });
    await user.click(screen.getByRole("button", { name: "Guardar movimiento" }));

    expect(await screen.findByText(MOVEMENTS_MARKER)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Movimiento guardado.");
    expect(screen.getByText("?from=2026-11-08&to=2026-11-08")).toBeInTheDocument();
    const list = await transactionsRepo.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ amount: 25_000, type: "expense", paymentMethod: "cash", date: "2026-11-08" });
  });

  it("returns to the tour after saving a movement started there", async () => {
    renderAt("/tour");
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "Registrar en recorrido" }));
    await user.type(await screen.findByLabelText("Monto"), "250");
    await user.type(screen.getByLabelText("Descripción"), "Súper");
    await user.click(screen.getByRole("button", { name: "Guardar movimiento" }));

    expect(await screen.findByRole("link", { name: "Registrar en recorrido" })).toBeInTheDocument();
    expect(await transactionsRepo.list()).toHaveLength(1);
  });

  it.each([
    ["Efectivo", "cash"],
    ["Transferencia", "transfer"],
    ["Débito de prueba", "debit"],
  ] as const)("saves %s after switching from an invalid MSI draft", async (label, paymentMethod) => {
    await cardsRepo.create({
      bank: "Crédito de prueba", holderName: "Prueba", cardType: "credit", cutDay: 10,
      paymentDay: 15, priority: 0,
    });
    const debit = await cardsRepo.create({
      bank: "Débito de prueba", holderName: "Prueba", cardType: "debit", priority: 1,
    });
    renderAt("/transactions/new");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Monto"), "123,45");
    await user.type(screen.getByLabelText("Descripción"), "Compra");
    await user.click(screen.getByRole("button", { name: "A meses" }));
    await user.click(screen.getByRole("button", { name: "Otro" }));
    await user.type(screen.getByLabelText("Número de meses"), "60");
    expect(screen.getByRole("button", { name: "Guardar movimiento" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Gasto" }));
    await user.click(screen.getByRole("button", { name: label }));
    const save = screen.getByRole("button", { name: "Guardar movimiento" });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(await screen.findByText(MOVEMENTS_MARKER)).toBeInTheDocument();
    const rows = await db.transactions.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "expense", paymentMethod, amount: 12_345 });
    expect(rows[0]).not.toHaveProperty("msiMonths");
    if (paymentMethod === "debit") expect(rows[0]).toHaveProperty("cardId", debit.id);
    else expect(rows[0]).not.toHaveProperty("cardId");
  });

  it("does not offer archived cards for new expenses", async () => {
    await cardsRepo.create({
      bank: "Débito archivado", holderName: "Prueba", cardType: "debit", priority: 0, archived: true,
    });
    renderAt("/transactions/new");
    expect(await screen.findByRole("button", { name: "Efectivo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Débito archivado" })).not.toBeInTheDocument();
  });

  it("simulates a card purchase from the draft without saving it", async () => {
    await cardsRepo.create({
      bank: "PLATA", holderName: "Prueba", cardType: "credit", cutDay: 10,
      daysToPayAfterCut: 5, priority: 0, monthlySpendingLimit: 10_000,
    });
    await settingsRepo.update({ incomeSchedule: { frequency: "monthly", amountCents: 12_000, payDay: 1 } });
    renderAt("/transactions/new");
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Simular compra" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await user.type(screen.getByLabelText("Monto"), "150");
    await user.click(screen.getByRole("button", { name: "PLATA" }));
    fireEvent.change(screen.getByLabelText("Fecha del movimiento"), { target: { value: "2026-12-11" } });
    await user.click(button);

    expect(screen.getByText("15 de enero de 2027")).toBeInTheDocument();
    expect(screen.getByText(/Exceso sobre tu tope:.*50.00.*enero 2027/)).toBeInTheDocument();
    expect(screen.getByText(/Déficit previsto:.*30.00.*enero 2027/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar movimiento" })).toBeDisabled();
    expect(await transactionsRepo.list()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Ingreso" }));
    expect(screen.queryByRole("button", { name: "Simular compra" })).not.toBeInTheDocument();
  });

  it("the close button returns to the previous screen", async () => {
    renderAt("/transactions/new");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Cerrar" }));
    await waitFor(() => {
      expect(screen.getByText(MOVEMENTS_MARKER)).toBeInTheDocument();
    });
  });
});
