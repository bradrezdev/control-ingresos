import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/layout/AppShell";
import { TourInvitation } from "@/features/tour/TourInvitation";
import { AppTour } from "./AppTour";

function Destination() {
  const { pathname, search, hash } = useLocation();
  return (
    <AppShell>
      <p>{pathname}{search}{hash}</p>
      <Link to="/recorrido">Recorrido de la app</Link>
    </AppShell>
  );
}

function renderWalkthrough(entry = "/") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/recorrido" element={<AppShell><AppTour /></AppShell>} />
        <Route path="/" element={<AppShell><h1>Inicio</h1><Link to="/settings">Ajustes</Link><TourInvitation /></AppShell>} />
        <Route path="*" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Recorrido de la app", () => {
  it("uses the existing destinations and resumes the current step after leaving", async () => {
    const user = userEvent.setup();
    renderWalkthrough();
    expect(screen.getByRole("heading", { name: "Inicio" })).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Recorrido de la app · 3 pasos" }));
    expect(screen.getByRole("heading", { name: "Configura tus ingresos" })).toHaveFocus();
    await user.click(screen.getByRole("link", { name: "Ir a ingresos" }));
    expect(screen.getByText("/settings#ingresos-y-moneda")).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Recorrido de la app" }));
    expect(screen.getByText("Paso 1 de 3")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("heading", { name: "Agrega una tarjeta" })).toHaveFocus();
    await user.click(screen.getByRole("link", { name: "Agregar tarjeta" }));
    expect(screen.getByText("/cards?sheet=new")).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Inicio" }));
    await user.click(screen.getByRole("link", { name: "Continuar recorrido" }));
    expect(screen.getByText("Paso 2 de 3")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("link", { name: "Nuevo movimiento" })).toHaveAttribute("href", "/transactions/new");
  });

  it("can be skipped without blocking the app and remains available in Settings", async () => {
    const user = userEvent.setup();
    renderWalkthrough();
    await user.click(screen.getByRole("link", { name: "Recorrido de la app · 3 pasos" }));
    await user.click(screen.getByRole("button", { name: "Omitir recorrido" }));
    expect(screen.getByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /recorrido/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Ajustes" }));
    await user.click(screen.getByRole("link", { name: "Recorrido de la app" }));
    expect(screen.getByText("Paso 1 de 3")).toBeVisible();
  });

  it("hides the invitation after completion, remembers the state and can restart", async () => {
    const user = userEvent.setup();
    const initial = renderWalkthrough("/recorrido");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(screen.getByRole("button", { name: "Atrás" }));
    expect(screen.getByText("Paso 2 de 3")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.click(screen.getByRole("button", { name: "Finalizar recorrido" }));
    await user.click(screen.getByRole("link", { name: "Ir a Inicio" }));
    expect(screen.queryByRole("link", { name: /recorrido/i })).not.toBeInTheDocument();
    initial.unmount();

    renderWalkthrough("/recorrido");
    expect(screen.getByRole("heading", { name: "Recorrido completado" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reiniciar recorrido" }));
    expect(screen.getByText("Paso 1 de 3")).toBeVisible();
  });

  it("can hide the first-run invitation without opening the walkthrough", async () => {
    const user = userEvent.setup();
    const initial = renderWalkthrough();
    await user.click(screen.getByRole("button", { name: "Ocultar invitación al recorrido" }));
    expect(screen.getByRole("heading", { name: "Inicio" })).toBeVisible();
    initial.unmount();
    renderWalkthrough();
    expect(screen.queryByRole("link", { name: /recorrido/i })).not.toBeInTheDocument();
  });
});
