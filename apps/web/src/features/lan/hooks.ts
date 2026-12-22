import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

export const onError = (e: unknown) => void toast.error((e as Error).message);

/** Refreshes the cached LAN queries ("lan-schedule", "lan-calls"…) of one event. */
export function useRefresh(eventId: number) {
  const qc = useQueryClient();
  return (...names: string[]) => {
    for (const n of names) void qc.invalidateQueries({ queryKey: [n, eventId] });
  };
}

/** `<input type="datetime-local">` value <-> ISO string. */
export const toLocalInput = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);
