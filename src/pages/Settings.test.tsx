/**
 * Settings screen — control-ingresos (redesign-ui-2026, T8)
 *
 * REDESIGN §Fase 4 "Ajustes": back button in the header, sections in
 * cards, "Guardar cambios" gray/disabled until the form is dirty, primary
 * when there are pending changes, and the "Cambios guardados" message
 * after saving. All copy uses es-MX tuteo.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { Settings } from "@/pages/Settings";
import { db } from "@/db/database";
import { settingsRepo } from "@/db/repositories";

function renderAt(path = "/settings"): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/" element={<div>Inicio</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Settings (redesign T8)", () => {
  beforeEach(async () => {
    await db.settings.clear();
    await settingsRepo.update({ monthlyLimit: 250_000, currency: "MXN" });
  });

  it("has a 44px back button labelled Volver and the title Ajustes", () => {
    renderAt();
    const back = screen.getByRole("link", { name: "Volver" });
    expect(back).toHaveClass("size-11");
    expect(screen.getByRole("heading", { name: "Ajustes" })).toBeInTheDocument();
  });

  it("groups the currency and schedule, removes the old budget UI and links the tour", async () => {
    renderAt();
    const section = await screen.findByRole("region", { name: "Ingresos y moneda" });
    expect(within(section).getByLabelText("Moneda")).toBeInTheDocument();
    expect(within(section).getByLabelText("Frecuencia de cobro")).toBeInTheDocument();
    expect(screen.queryByText("Presupuesto y moneda")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Límite mensual")).not.toBeInTheDocument();
    expect(screen.getByRole("link", {name:"Recorrido de la app"})).toHaveAttribute("href", "/recorrido");
    expect(screen.getByText("Apariencia")).toBeInTheDocument();
    expect(screen.getByText("Respaldo de datos")).toBeInTheDocument();
  });

  it("keeps Guardar cambios disabled until there are changes and confirms after saving", async () => {
    renderAt();
    const user = userEvent.setup();

    const save = await screen.findByRole("button", { name: "Guardar cambios" });
    expect(save).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Moneda"), "USD");

    await waitFor(() => expect(save).toBeEnabled());

    await user.click(save);

    expect(await screen.findByText("Cambios guardados")).toBeInTheDocument();
    await waitFor(() => expect(save).toBeDisabled());
    expect(await settingsRepo.get()).toMatchObject({ monthlyLimit: 250_000, currency: "USD" });
  });

  it("saves and removes a weekly income schedule without changing the monthly limit", async () => {
    renderAt();
    const user = userEvent.setup();
    const frequency = await screen.findByLabelText("Frecuencia de cobro");
    await user.selectOptions(frequency, "weekly");
    await user.type(screen.getByLabelText("Ingreso neto por cobro"), "3000");
    await user.type(screen.getByLabelText("Fecha de referencia"), "2026-12-04");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(async () => expect(await settingsRepo.get()).toMatchObject({
      monthlyLimit: 250_000,
      incomeSchedule: { frequency: "weekly", amountCents: 300_000, anchorDate: "2026-12-04" },
    }));
    await screen.findByText("Cambios guardados");
    await user.selectOptions(frequency, "none");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(async () => expect((await settingsRepo.get())?.incomeSchedule).toBeUndefined());
  });
  it("persists the detailed-view switch independently of the income form",async()=>{
    renderAt();
    const user=userEvent.setup();
    const toggle=await screen.findByRole("switch",{name:"Vista con más detalles"});
    expect(toggle).toHaveAttribute("aria-checked","false");
    await user.click(toggle);
    await waitFor(()=>expect(toggle).toHaveAttribute("aria-checked","true"));
    expect(await settingsRepo.get()).toMatchObject({detailedView:true,monthlyLimit:250_000,currency:"MXN"});
    await user.click(toggle);
    await waitFor(()=>expect(toggle).toHaveAttribute("aria-checked","false"));
  });

});
