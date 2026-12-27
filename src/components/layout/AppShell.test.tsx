import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { AppShell } from "./AppShell";

function LocationReader(): React.JSX.Element {
  const location = useLocation();
  return (
    <div data-testid="location">
      {location.pathname}
      {location.state && typeof location.state === "object"
        ? `|openCreate=${String((location.state as { openCreate?: boolean }).openCreate)}`
        : ""}
    </div>
  );
}

function Wrapper({
  children,
  initialEntries = ["/"],
}: {
  children: React.ReactNode;
  initialEntries?: string[];
}): React.JSX.Element {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              {children}
              <LocationReader />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

describe("AppShell", () => {
  it("renders the main navigation", () => {
    render(
      <Wrapper>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    expect(
      screen.getByRole("navigation", { name: "Navegación principal" }),
    ).toBeInTheDocument();
  });

  it("orders the destinations as Inicio, Movimientos, +, Tarjetas, Fijos", () => {
    render(
      <Wrapper>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    const links = within(nav).getAllByRole("link");

    expect(links).toHaveLength(5);
    expect(links[0]).toHaveAttribute("href", "/");
    expect(links[1]).toHaveAttribute("href", "/transactions");
    expect(links[2]).toHaveAttribute("href", "/transactions/new");
    expect(links[2]).toHaveAttribute("aria-label", "Nueva transacción");
    expect(links[3]).toHaveAttribute("href", "/cards");
    expect(links[4]).toHaveAttribute("href", "/fixed-payments");
  });

  it("marks the active section with aria-current=page", () => {
    render(
      <Wrapper initialEntries={[`/cards`]}>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    const active = screen.getByRole("link", { current: "page" });
    expect(active).toHaveAttribute("href", "/cards");
    expect(active).toHaveClass("bg-selected");
    expect(active).toHaveTextContent("Tarjetas");
    expect(active.querySelector("svg")).not.toBeNull();
  });

  it("navigates to /transactions/new without openCreate state when the + button is clicked", async () => {
    const user = userEvent.setup();
    render(
      <Wrapper>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    const addButton = screen.getByRole("link", { name: "Nueva transacción" });
    await user.click(addButton);

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/transactions/new",
    );
    expect(screen.getByTestId("location")).not.toHaveTextContent("openCreate");
  });

  it("keeps the + button circular on narrow screens", () => {
    render(
      <Wrapper>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    const addButton = screen.getByRole("link", { name: "Nueva transacción" });

    // A shrinkable FAB loses width when the bar gets tight and turns the
    // circle into a pill; it must keep its 56x56 box.
    expect(addButton.className).toContain("shrink-0");
    expect(addButton.className).toContain("rounded-full");
    expect(addButton.className).toContain("size-14");
  });

  it("applies the page padding once, on the shell", () => {
    render(
      <Wrapper>
        <AppShell>
          <div>Content</div>
        </AppShell>
      </Wrapper>,
    );
    // Exactly one padded column: the shell owns it.
    expect(document.querySelectorAll("main.app-main")).toHaveLength(1);
  });
});
