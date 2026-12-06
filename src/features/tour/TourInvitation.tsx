import { useState } from "react";
import { Link } from "react-router";
import { Compass, X } from "lucide-react";
import { PaperCard } from "@/components/ui/design";
import { readTourProgress, saveTourProgress } from "./progress";

export function TourInvitation({ resumeOnly = false }: { resumeOnly?: boolean }): React.JSX.Element | null {
  const [progress, setProgress] = useState(readTourProgress);
  const started = progress.status === "in_progress";
  if (progress.status === "complete" || (!started && (resumeOnly || progress.hideInvitation))) return null;

  function dismiss() {
    const next = { ...progress, hideInvitation: true, status: "paused" as const };
    setProgress(next);
    saveTourProgress(next);
  }

  return (
    <PaperCard as="div" className={`${resumeOnly ? "mb-4" : ""} flex items-center gap-2 bg-selected px-3 py-1 text-primary`}>
      <Link className="flex min-h-11 flex-1 items-center gap-2 rounded-lg px-1 py-2 text-sm font-semibold" to="/recorrido">
        <Compass className="size-5 shrink-0" aria-hidden />
        {started ? "Continuar recorrido" : "Recorrido de la app · 3 pasos"}
      </Link>
      {!resumeOnly ? (
        <button type="button" onClick={dismiss} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-surface"
          aria-label="Ocultar invitación al recorrido">
          <X className="size-4" aria-hidden />
        </button>
      ) : null}
    </PaperCard>
  );
}
