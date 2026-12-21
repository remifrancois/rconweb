import type { Team } from "@rcon/shared";
import { cn } from "@/lib/utils";

export const teamColor = (t: Team | string | null | undefined) =>
  t === "CT" ? "text-sky-600 dark:text-sky-400" : t === "TERRORIST" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground";

export function SideBadge({ side, className }: { side: "CT" | "TERRORIST"; className?: string }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
        side === "CT" ? "bg-sky-500/15 text-sky-600 dark:text-sky-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
        className,
      )}
    >
      {side === "CT" ? "CT" : "T"}
    </span>
  );
}
