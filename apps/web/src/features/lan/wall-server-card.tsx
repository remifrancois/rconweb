import { teamColor } from "@/components/shared/team";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import type { LanWall } from "@/lib/api";

/** One server of the event on the wall: live match score, or a quiet summary. */
export function WallServerCard({ s }: { s: LanWall["servers"][number] }) {
  const { t, tp } = useT();
  const m = s.match && s.match.phase !== "ended" ? s.match : null;
  const side2 = m?.team1Side === "CT" ? "TERRORIST" : "CT";
  return (
      <div className={cn("rounded-2xl border bg-card/80 p-5", m?.phase === "live" && "border-emerald-500/50")}>
        <div className="flex items-center justify-between text-lg">
          <span className="font-semibold">{s.name}</span>
          <span className={cn("text-sm", s.status?.online ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>{s.status?.online ? s.status.info?.map : t("lan.offline")}</span>
        </div>
        {m ? (
          <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <span className="truncate text-right text-xl font-semibold">{m.settings.team1}</span>
            <span className="font-mono text-5xl font-bold tabular-nums">
              <span className={teamColor(m.team1Side)}>{m.score1}</span>
              <span className="mx-2 text-muted-foreground">:</span>
              <span className={teamColor(side2)}>{m.score2}</span>
            </span>
            <span className="truncate text-xl font-semibold">{m.settings.team2}</span>
            <span className="col-span-3 text-center text-sm uppercase tracking-wide text-muted-foreground">
              {m.phase === "warmup" || m.phase === "halftime"
                ? `${t(`matchPhaseShort.${m.phase}`)} · ${t("overview.ready", { n: m.ready.length, total: m.settings.readyNeeded })}`
                : t(`matchPhaseShort.${m.phase}`)}
            </span>
          </div>
        ) : (
          <div className="mt-3 flex items-center justify-between text-muted-foreground">
            <span>{s.status?.info ? tp("players.count", s.status.info.players - s.status.info.bots) : "—"}</span>
            <span className="font-mono text-2xl">
              <span className="text-sky-600 dark:text-sky-400">{s.scoreCT}</span> : <span className="text-amber-600 dark:text-amber-400">{s.scoreT}</span>
            </span>
          </div>
        )}
      </div>
  );
}
