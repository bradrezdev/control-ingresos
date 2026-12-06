import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";

interface CardCarouselProps {
  label: string;
  items: Array<{ id: string; content: ReactNode }>;
  variant: "preview" | "wallet";
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}

/** Common horizontal scrolling surface. Touch gestures are entirely native. */
export function CardCarousel({
  label,
  items,
  variant,
  selectedId,
  onSelect,
}: CardCarouselProps): React.JSX.Element {
  const viewport = useRef<HTMLDivElement>(null);
  const initialIndex = Math.max(0, items.findIndex(({ id }) => id === selectedId));
  const initialId = items[initialIndex]?.id ?? null;
  const [visibleId, setVisibleId] = useState(initialId);
  const currentId = useRef(initialId);
  const ids = JSON.stringify(items.map(({ id }) => id));
  const activeIndex = Math.max(0, items.findIndex(({ id }) => id === visibleId));

  function scrollToIndex(index: number) {
    const target = items[index];
    const track = viewport.current;
    const slide = track?.children.item(index);
    if (!target || !track || !slide) return;
    updateSelection(target.id);
    track.scrollTo?.({
      left: track.scrollLeft + slide.getBoundingClientRect().left - track.getBoundingClientRect().left,
      behavior: "instant",
    });
  }

  function updateSelection(id: string) {
    if (currentId.current === id) return;
    currentId.current = id;
    setVisibleId(id);
    onSelect?.(id);
  }

  useLayoutEffect(() => {
    const orderedIds: string[] = JSON.parse(ids);
    const requestedId = selectedId ?? currentId.current;
    const index = Math.max(0, orderedIds.indexOf(requestedId ?? ""));
    const id = orderedIds[index] ?? null;
    const track = viewport.current;
    const slide = track?.children.item(index);
    // Align on external selection, initial mount, and reorder, but never
    // snap back in response to selection produced by a native scroll.
    if (currentId.current !== id || track?.dataset.order !== ids) {
      currentId.current = id;
      setVisibleId(id);
      if (track && slide) {
        track.scrollLeft += slide.getBoundingClientRect().left - track.getBoundingClientRect().left;
      }
    }
    if (track) track.dataset.order = ids;
  }, [ids, selectedId]);

  const multiple = items.length > 1;

  return (
    <div className="min-w-0">
      {multiple ? (
        <div className="mb-1 flex items-center justify-between text-xs text-muted">
          <span className="font-semibold tabular-nums">
            {activeIndex + 1} de {items.length}<span className="ml-1.5 font-normal">· Desliza</span>
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              aria-label="Tarjeta anterior"
              disabled={activeIndex === 0}
              className="grid size-11 place-items-center rounded-full bg-surface-inset text-primary hover:bg-primary/10 disabled:text-muted disabled:opacity-50"
              onClick={() => scrollToIndex(activeIndex - 1)}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Siguiente tarjeta"
              disabled={activeIndex === items.length - 1}
              className="grid size-11 place-items-center rounded-full bg-surface-inset text-primary hover:bg-primary/10 disabled:text-muted disabled:opacity-50"
              onClick={() => scrollToIndex(activeIndex + 1)}
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}
      <div
        ref={viewport}
        role="region"
        aria-label={label}
        tabIndex={multiple ? 0 : undefined}
        className="relative flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-1 outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || !multiple) return;
          const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          const destination = event.key === "Home" ? 0
            : event.key === "End" ? items.length - 1
              : direction ? Math.min(items.length - 1, Math.max(0, activeIndex + direction)) : undefined;
          if (destination === undefined) return;
          event.preventDefault();
          scrollToIndex(destination);
        }}
        onScroll={(event) => {
          const track = event.currentTarget;
          if (!multiple || track.scrollWidth <= track.clientWidth) return;
          const trackLeft = track.getBoundingClientRect().left;
          let nearestIndex = 0;
          let shortest = Infinity;
          Array.from(track.children).forEach((slide, index) => {
            const distance = Math.abs(slide.getBoundingClientRect().left - trackLeft);
            if (distance < shortest) {
              nearestIndex = index;
              shortest = distance;
            }
          });
          const reachedEnd = track.scrollWidth - track.clientWidth - track.scrollLeft <= 1;
          const visible = items[reachedEnd ? items.length - 1 : nearestIndex];
          if (visible) updateSelection(visible.id);
        }}
      >
        {items.map((item, index) => (
          <div
            key={item.id}
            role="group"
            aria-label={`Tarjeta ${index + 1} de ${items.length}`}
            aria-current={item.id === visibleId ? "true" : undefined}
            className={cn(
              "min-w-0 shrink-0 snap-start",
              variant === "preview" && multiple ? "basis-[91%] sm:basis-[85%]" : "basis-full",
            )}
          >
            {item.content}
          </div>
        ))}
      </div>
    </div>
  );
}
