import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CardCarousel } from "./CardCarousel";

const items = [
  { id: "a", content: <p>Plata</p> },
  { id: "b", content: <p>Stori</p> },
  { id: "c", content: <p>Otra</p> },
];

describe("CardCarousel", () => {
  it("selecciona la tarjeta que coincide con el desplazamiento nativo", () => {
    const onSelect = vi.fn();
    render(<CardCarousel label="Cartera" items={items} variant="wallet" onSelect={onSelect} />);
    const viewport = screen.getByRole("region", { name: "Cartera" });
    const slides = within(viewport).getAllByRole("group");
    Object.defineProperties(viewport, {
      clientWidth: { value: 300 },
      scrollWidth: { value: 924 },
    });
    slides.forEach((slide, index) => {
      vi.spyOn(slide, "getBoundingClientRect").mockImplementation(
        () => DOMRect.fromRect({ x: 312 * index - viewport.scrollLeft, width: 300 }),
      );
    });

    viewport.scrollLeft = 312;
    fireEvent.scroll(viewport);
    expect(slides[1]).toHaveAttribute("aria-current", "true");
    expect(onSelect).toHaveBeenLastCalledWith("b");
  });

  it("selecciona otra tarjeta al archivar la activa", () => {
    const { rerender } = render(
      <CardCarousel label="Cartera" items={items} variant="wallet" selectedId="b" />,
    );
    expect(screen.getByRole("group", { name: "Tarjeta 2 de 3" })).toHaveAttribute("aria-current", "true");

    rerender(
      <CardCarousel label="Cartera" items={[items[0]!, items[2]!]} variant="wallet" selectedId="b" />,
    );
    expect(screen.getByRole("group", { name: "Tarjeta 1 de 2" })).toHaveAttribute("aria-current", "true");
  });
});
