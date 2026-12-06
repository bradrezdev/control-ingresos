/**
 * CardsSkeleton — control-ingresos (redesign-ui-2026, T5)
 *
 * Loading placeholder mirroring the screen layout: hero block, then two
 * card tiles. Fixed dimensions avoid layout shift when data arrives.
 */
import { Skeleton } from "@/components/ui/Skeleton";

export function CardsSkeleton(): React.JSX.Element {
  return (
    <div role="status" aria-label="Cargando tarjetas" className="flex flex-col gap-4">
      <Skeleton className="h-12 w-36 rounded-md" />
      <Skeleton className="h-6 w-32 rounded-sm" />
      <Skeleton className="aspect-[1.4/1] w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
