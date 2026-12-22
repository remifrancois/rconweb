import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useServers } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Level = "green" | "orange" | "red";

// Explicit colours on purpose: these lights are the only coloured elements of the monochrome UI.
const DOT: Record<Level, string> = {
  green: "bg-[#22c55e] shadow-[0_0_8px_#22c55e]",
  orange: "bg-[#f97316] shadow-[0_0_8px_#f97316]",
  red: "bg-[#ef4444] shadow-[0_0_8px_#ef4444]",
};

function Light({ label, level, detail }: { label: string; level: Level; detail: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="status" aria-label={`${label}: ${detail}`} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
          <span className={cn("size-2.5 rounded-full", DOT[level])} />
          <span className="hidden text-muted-foreground md:inline">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {label}: {detail}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Top-bar lights.
 * Servers: green = all servers answer, orange = some do, red = none.
 * In game: green = a match is live, orange = players connected or a match is warming up / paused, red = nobody playing.
 */
export function StatusLights() {
  const { t, tp } = useT();
  const { data: servers } = useServers();
  const matches = useQuery({ queryKey: ["matches"], queryFn: api.matches, refetchInterval: 15_000 });

  const total = servers?.length ?? 0;
  const online = servers?.filter((s) => s.status?.info).length ?? 0;
  const serversLevel: Level = total > 0 && online === total ? "green" : online > 0 ? "orange" : "red";

  const humans = servers?.reduce((n, s) => n + Math.max(0, (s.status?.info?.players ?? 0) - (s.status?.info?.bots ?? 0)), 0) ?? 0;
  const active = (matches.data ?? []).filter((m) => m.phase !== "ended");
  const liveCount = active.filter((m) => m.phase === "live" || m.phase === "halftime").length;
  const gameLevel: Level = liveCount > 0 ? "green" : active.length > 0 || humans > 0 ? "orange" : "red";

  return (
    <div className="flex items-center gap-2">
      <Light label={t("status.servers")} level={serversLevel} detail={t("status.serversOnline", { online, total })} />
      <Light
        label={t("status.inGame")}
        level={gameLevel}
        detail={
          liveCount > 0 ? tp("status.liveMatch", liveCount) : active.length > 0 ? tp("status.startingMatch", active.length) : humans > 0 ? tp("status.playersNoMatch", humans) : t("status.nobody")
        }
      />
    </div>
  );
}
