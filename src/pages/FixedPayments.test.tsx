import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { db } from "@/db/database";
import { cardsRepo, fixedPaymentsRepo, settingsRepo } from "@/db/repositories";
import { FixedPayments } from "./FixedPayments";

async function seedCards() {
  const credit = await cardsRepo.create({
    bank: "Oro", holderName: "Persona de prueba", cardType: "credit",
    cutDay: 10, paymentDay: 20, priority: 0,
  });
  const debit = await cardsRepo.create({
    bank: "Nómina", holderName: "Persona de prueba", cardType: "debit", priority: 1,
  });
  return { credit, debit };
}

async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  render(<MemoryRouter><FixedPayments /></MemoryRouter>);
  const buttons = await screen.findAllByRole("button", { name: "Agregar pago fijo" });
  await user.click(buttons[0]!);
  return within(await screen.findByRole("dialog", { name: "Nuevo pago fijo" }));
}

async function fillBase(dialog: ReturnType<typeof within>, user: ReturnType<typeof userEvent.setup>) {
  await user.type(dialog.getByLabelText("Monto"), "154.75");
  await user.type(dialog.getByLabelText("Descripción"), "  Servicio recurrente  ");
  await user.clear(dialog.getByLabelText("Día del mes"));
  await user.type(dialog.getByLabelText("Día del mes"), "19");
  await user.selectOptions(dialog.getByLabelText("Frecuencia"), "quarterly");
}

beforeEach(async () => {
  await db.fixedPayments.clear();
  await db.cards.clear();
  await db.transactions.clear();
  await settingsRepo.getOrCreate();
});

describe("FixedPayments — nuevo pago fijo", () => {
  it.each([
    { key: "cash", label: "Efectivo", card: null },
    { key: "transfer", label: "Transferencia", card: null },
    { key: "debit", label: "Débito", card: "Nómina" },
    { key: "credit", label: "Crédito", card: "Oro" },
  ])("saves $label with the date and cadence without creating a movement", async ({ key, label, card }) => {
    await seedCards();
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await fillBase(dialog, user);
    await user.click(dialog.getByRole("button", { name: label }));
    if (card) {
      const option = await dialog.findByRole("option", { name: card }) as HTMLOptionElement;
      const field = dialog.getByRole("combobox", { name: `Tarjeta de ${label.toLowerCase()}` });
      expect(dialog.getByRole("button", { name: "Guardar pago fijo" })).toBeDisabled();
      await user.selectOptions(field, option.value);
    } else {
      expect(dialog.queryByLabelText(/Tarjeta de/)).not.toBeInTheDocument();
    }
    if (key === "credit") {
      await user.selectOptions(dialog.getByLabelText(/Meses sin intereses/), "3");
      expect(dialog.getByText(/Cuota mensual/)).toBeInTheDocument();
    }
    await user.click(dialog.getByRole("button", { name: "Guardar pago fijo" }));
    await screen.findByText("Pago fijo guardado.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const matching = (await cardsRepo.list()).find((item) => item.bank === card);
    const items = await fixedPaymentsRepo.list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      amount: 15475, description: "Servicio recurrente", paymentDay: 19,
      period: "quarterly", paymentMethod: key,
    });
    expect(items[0]?.cardId).toBe(matching?.id);
    expect(items[0]?.msiMonths).toBe(key === "credit" ? 3 : undefined);
    expect(await db.transactions.count()).toBe(0);
  });

  it("keeps the draft on save failure and retries without a duplicate", async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await fillBase(dialog, user);
    const create = vi.spyOn(fixedPaymentsRepo, "create").mockRejectedValueOnce(new Error("disk"));
    try {
      await user.click(dialog.getByRole("button", { name: "Guardar pago fijo" }));
      expect(await dialog.findByRole("alert")).toHaveTextContent("Tus datos siguen aquí");
      expect(dialog.getByLabelText("Monto")).toHaveValue("154.75");
      expect(dialog.getByLabelText("Frecuencia")).toHaveValue("quarterly");
      expect(await fixedPaymentsRepo.list()).toHaveLength(0);
      await user.click(dialog.getByRole("button", { name: "Reintentar guardado" }));
      await screen.findByText("Pago fijo guardado.");
      expect(create).toHaveBeenCalledTimes(2);
      expect(await fixedPaymentsRepo.list()).toHaveLength(1);
    } finally {
      create.mockRestore();
    }
  });

  it("clears card and installments after switching away from credit in the draft", async () => {
    const { credit, debit } = await seedCards();
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await fillBase(dialog, user);
    await user.click(dialog.getByRole("button", { name: "Crédito" }));
    await dialog.findByRole("option", { name: credit.bank });
    await user.selectOptions(dialog.getByLabelText("Tarjeta de crédito"), credit.id);
    await user.selectOptions(dialog.getByLabelText(/Meses sin intereses/), "12");
    await user.click(dialog.getByRole("button", { name: "Débito" }));
    expect(dialog.queryByLabelText(/Meses sin intereses/)).not.toBeInTheDocument();
    expect(dialog.getByLabelText("Tarjeta de débito")).toHaveValue("");
    await user.selectOptions(dialog.getByLabelText("Tarjeta de débito"), debit.id);
    await user.click(dialog.getByRole("button", { name: "Transferencia" }));
    await user.click(dialog.getByRole("button", { name: "Guardar pago fijo" }));
    await screen.findByText("Pago fijo guardado.");
    const [saved] = await fixedPaymentsRepo.list();
    expect(saved?.paymentMethod).toBe("transfer");
    expect(saved?.cardId).toBeUndefined();
    expect(saved?.msiMonths).toBeUndefined();
  });

  it("reports when no matching debit card exists instead of attempting to save", async () => {
    const user = userEvent.setup();
    const dialog = await openCreate(user);
    await fillBase(dialog, user);
    await user.click(dialog.getByRole("button", { name: "Débito" }));
    expect(await dialog.findByText("Agrega una tarjeta de débito en Tarjetas.")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Guardar pago fijo" })).toBeDisabled();
    expect(await fixedPaymentsRepo.list()).toHaveLength(0);
  });

  it("blocks duplicate submissions and close during an in-flight write", async () => {
    const realCreate = fixedPaymentsRepo.create;
    let finish = () => {};
    const delay = new Promise<void>((resolve) => { finish = resolve; });
    const create = vi.spyOn(fixedPaymentsRepo, "create").mockImplementation(async (input) => {
      await delay;
      return realCreate(input);
    });
    try {
      const user = userEvent.setup();
      const dialog = await openCreate(user);
      await fillBase(dialog, user);
      await user.click(dialog.getByRole("button", { name: "Guardar pago fijo" }));
      expect(await dialog.findByRole("button", { name: "Guardando…" })).toBeDisabled();
      await user.keyboard("{Escape}");
      await user.click(dialog.getByRole("button", { name: "Cerrar" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      fireEvent.submit(dialog.getByLabelText("Monto").closest("form")!);
      expect(create).toHaveBeenCalledOnce();
      await act(async () => finish());
      await screen.findByText("Pago fijo guardado.");
      expect(await fixedPaymentsRepo.list()).toHaveLength(1);
    } finally {
      finish();
      create.mockRestore();
    }
  });


  it("hides archived accounts on create but preserves an archived card already linked to a payment", async () => {
    const { credit } = await seedCards();
    await cardsRepo.archive(credit.id);
    await fixedPaymentsRepo.create({
      amount: 1500, description: "Cargo de tarjeta archivada", paymentDay: 1,
      period: "monthly", paymentMethod: "credit", cardId: credit.id,
    });
    const user = userEvent.setup();
    const creation = await openCreate(user);
    await user.click(creation.getByRole("button", { name: "Crédito" }));
    await creation.findByRole("option", { name: "No hay tarjetas disponibles" });
    expect(creation.queryByRole("option", { name: /Oro/ })).not.toBeInTheDocument();
    await user.click(creation.getByRole("button", { name: "Cancelar" }));

    await user.click(await screen.findByRole("button", { name: /Cargo de tarjeta archivada/ }));
    const detail = within(await screen.findByRole("dialog", { name: "Cargo de tarjeta archivada" }));
    await user.click(detail.getByRole("button", { name: "Editar" }));
    const editing = within(await screen.findByRole("dialog", { name: "Editar pago fijo" }));
    expect(await editing.findByRole("option", { name: "Oro (archivada)" })).toBeInTheDocument();
    expect(editing.getByLabelText("Tarjeta de crédito")).toHaveValue(credit.id);
  });

  it("clears discontinued MSI, account and category on edit without changing identity or cadence", async () => {
    const { credit } = await seedCards();
    const existing = await fixedPaymentsRepo.create({
      amount: 120_000, description: "Seguro anual", paymentDay: 20,
      period: "bimonthly", paymentMethod: "credit", cardId: credit.id, msiMonths: 6, category: "Auto",
    });
    const user = userEvent.setup();
    render(<MemoryRouter><FixedPayments /></MemoryRouter>);
    await user.click(await screen.findByRole("button", { name: /Seguro anual/ }));
    const detail = within(await screen.findByRole("dialog", { name: existing.description }));
    await user.click(detail.getByRole("button", { name: "Editar" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Editar pago fijo" }));
    await waitFor(() => expect(dialog.getByLabelText("Tarjeta de crédito")).toHaveValue(credit.id));
    await user.selectOptions(dialog.getByLabelText(/Meses sin intereses/), "");
    await user.clear(dialog.getByLabelText(/Categoría/));
    await user.click(dialog.getByRole("button", { name: "Efectivo" }));
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await screen.findByText("Cambios guardados.");
    const edited = await fixedPaymentsRepo.get(existing.id);
    expect(edited).toMatchObject({
      id: existing.id, createdAt: existing.createdAt,
      paymentDay: 20, period: "bimonthly", paymentMethod: "cash",
    });
    expect(edited?.cardId).toBeUndefined();
    expect(edited?.msiMonths).toBeUndefined();
    expect(edited?.category).toBeUndefined();
    expect(await fixedPaymentsRepo.list()).toHaveLength(1);
  });
});
