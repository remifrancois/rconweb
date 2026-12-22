import type { GameId, ServerStatus } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

const GAME_STYLE: Record<GameId, { label: string; className: string }> = {
  cs16: { label: "CS 1.6", className: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  css: { label: "CSS", className: "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  cs2: { label: "CS2", className: "border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400" },
};

export function GameBadge({ game }: { game: GameId }) {
  const s = GAME_STYLE[game];
  return (
    <Badge variant="outline" className={cn("font-mono", s.className)}>
      {s.label}
    </Badge>
  );
}

export function StatusDot({ status }: { status: ServerStatus | null | undefined }) {
  const color = !status ? "bg-muted-foreground" : status.online ? "bg-emerald-500" : "bg-red-500";
  return (
    <span className="relative inline-flex size-2.5">
      {status?.online && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-50" />}
      <span className={cn("relative inline-flex size-2.5 rounded-full", color)} />
    </span>
  );
}

export function PingText({ ping }: { ping: number | null | undefined }) {
  if (ping === null || ping === undefined) return <span className="text-muted-foreground">—</span>;
  const color = ping < 50 ? "text-emerald-600 dark:text-emerald-400" : ping < 100 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
  return <span className={cn("font-mono tabular-nums", color)}>{ping} ms</span>;
}

export function PlayerBar({ players, max, bots }: { players: number; max: number; bots: number }) {
  const { tp } = useT();
  const pct = max > 0 ? Math.min(100, (players / max) * 100) : 0;
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-mono tabular-nums text-foreground">
          {players}/{max}
        </span>
        {bots > 0 && <span className="text-muted-foreground">{tp("common.bots", bots)}</span>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
