import type { LanScheduleItem } from "@rcon/shared";

export type SchedulePhase = "past" | "now" | "next" | "later";

/** An item without a following one is considered running for this long. */
const LAST_ITEM_MS = 60 * 60_000;

/**
 * Labels each item relative to `now`: the item that started most recently and has not been followed
 * by another one is "now" (the last one only for an hour), the first future one is "next".
 */
export function classifySchedule(items: LanScheduleItem[], now: Date): { item: LanScheduleItem; phase: SchedulePhase }[] {
  const sorted = [...items].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  const t = now.getTime();
  const started = sorted.filter((i) => new Date(i.at).getTime() <= t).length;
  const last = sorted[started - 1];
  const lastRunning = !!last && (started < sorted.length || t - new Date(last.at).getTime() < LAST_ITEM_MS);
  return sorted.map((item, i) => {
    if (i < started) return { item, phase: i === started - 1 && lastRunning ? "now" : "past" };
    return { item, phase: i === started ? "next" : "later" };
  });
}

/** Minutes from `now` until `at`, rounded; negative when past. */
export const minutesUntil = (at: string, now: Date): number => Math.round((new Date(at).getTime() - now.getTime()) / 60_000);
