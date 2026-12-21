import { useSyncExternalStore } from "react";

/**
 * Interface text size. Tailwind sizes are in rem, so scaling the root font size scales the whole
 * UI (text, spacing, icons) like browser zoom, but only for this app and remembered per browser.
 */
export const TEXT_STEPS = [0.875, 1, 1.125, 1.25, 1.375, 1.5] as const;
const KEY = "rcon.textSize";
const DEFAULT_INDEX = 1;

const listeners = new Set<() => void>();

function readIndex(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isInteger(n) && n >= 0 && n < TEXT_STEPS.length && localStorage.getItem(KEY) !== null ? n : DEFAULT_INDEX;
  } catch {
    return DEFAULT_INDEX;
  }
}

let index = readIndex();

function apply(): void {
  document.documentElement.style.fontSize = `${TEXT_STEPS[index]! * 100}%`;
}

/** Call once before the first render so the page doesn't jump. */
export function initTextSize(): void {
  apply();
}

export function setTextSizeIndex(next: number): void {
  index = Math.max(0, Math.min(TEXT_STEPS.length - 1, next));
  try {
    localStorage.setItem(KEY, String(index));
  } catch {
    // private mode: keep it for this tab only
  }
  apply();
  listeners.forEach((l) => l());
}

export function useTextSize() {
  const i = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => index,
  );
  return {
    index: i,
    percent: Math.round(TEXT_STEPS[i]! * 100),
    canDecrease: i > 0,
    canIncrease: i < TEXT_STEPS.length - 1,
    isDefault: i === DEFAULT_INDEX,
    decrease: () => setTextSizeIndex(i - 1),
    increase: () => setTextSizeIndex(i + 1),
    reset: () => setTextSizeIndex(DEFAULT_INDEX),
  };
}
