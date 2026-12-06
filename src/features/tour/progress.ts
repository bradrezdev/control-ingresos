export type TourProgress = {
  step: number;
  status: "new" | "in_progress" | "paused" | "complete";
  hideInvitation: boolean;
};

const KEY = "control-ingresos:tour:v1";
const INITIAL: TourProgress = { step: 0, status: "new", hideInvitation: false };

export const TOUR_STEP_COUNT = 3;

export function readTourProgress(): TourProgress {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<TourProgress> | null;
    if (!saved || typeof saved.step !== "number" || !Number.isInteger(saved.step) || saved.step < 0 || saved.step >= TOUR_STEP_COUNT ||
      (saved.status !== "new" && saved.status !== "in_progress" && saved.status !== "paused" && saved.status !== "complete") ||
      typeof saved.hideInvitation !== "boolean") return INITIAL;

    return { step: saved.step, status: saved.status, hideInvitation: saved.hideInvitation };
  } catch {
    return INITIAL;
  }
}

export function saveTourProgress(progress: TourProgress): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // The walkthrough remains usable even when the browser blocks storage.
  }
}
