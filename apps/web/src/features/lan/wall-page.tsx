import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Crosshair, Maximize, Trophy, Users } from "lucide-react";
import { champion, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { teamColor } from "@/components/shared/team";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DisplayControls } from "@/components/layout/display-controls";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";

/** Full-screen view for a big screen at the venue. Updates live over the WebSocket. */
export function WallPage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["lan-wall", id], queryFn: () => api.lanWall(id), refetchInterval: 10_000 });
  const [now, setNow] = useState(new Date());
  const { t, tp, formatTime } = useT();
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const w = q.data;
  if (!w) return <div className="flex h-svh items-center justify-center text-muted-foreground">{t("common.loading")}</div>;

  return (
    <div className="min-h-svh bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.06),transparent_60%)] p-8">
      <header className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-5xl font-bold tracking-tight">{w.event.name}</h1>
          {w.event.venue && <p className="mt-1 text-xl text-muted-foreground">{w.event.venue}</p>}
        </div>
        <div className="flex items-center gap-6 text-right">
          <div>
            <div className="font-mono text-5xl font-semibold tabular-nums">{formatTime(now, { hour: "2-digit", minute: "2-digit" })}</div>
            <div className="flex items-center justify-end gap-1.5 text-lg text-muted-foreground">
              <Users className="size-5" /> {t("wall.checkedIn", { n: w.checkedIn, total: w.players })}
            </div>
          </div>
          <DisplayControls />
          <Button variant="ghost" size="icon" onClick={() => void document.documentElement.requestFullscreen()} aria-label={t("wall.fullScreen")}>
            <Maximize />
          </Button>
        </div>
      </header>

      <section className="mb-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {w.servers.map((s) => {
          const m = s.match && s.match.phase !== "ended" ? s.match : null;
          const side2 = m?.team1Side === "CT" ? "TERRORIST" : "CT";
          return (
            <div key={s.id} className={cn("rounded-2xl border bg-card/80 p-5", m?.phase === "live" && "border-emerald-500/50")}>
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
        })}
      </section>

      {w.tournaments.map((t) => (
        <WallTournament key={t.id} t={t} />
      ))}
    </div>
  );
}

function WallTournament({ t }: { t: TournamentRecord }) {
  const d = t.data!;
  const champ = champion(d);
  const { t: tr, tx } = useT();
  const name = (id: string | null) => t.teams.find((x) => x.id === id)?.name ?? tr("bracket.tbd");
  const rounds = (k: TournamentMatch["bracket"]) => [...new Set(d.matches.filter((m) => m.bracket === k).map((m) => m.round))].sort((a, b) => a - b);
  const brackets: TournamentMatch["bracket"][] = t.format === "round-robin" ? ["group"] : t.format === "swiss" ? ["swiss"] : ["winners", "losers", "grand-final", "third-place"];
  return (
    <section className="mb-10">
      <h2 className="mb-4 flex items-center gap-3 text-3xl font-semibold">
        <Trophy className="size-7 text-amber-600 dark:text-amber-400" /> {t.name}
        {champ && <span className="text-amber-600 dark:text-amber-400">— {name(champ)}</span>}
      </h2>
      <div className="grid gap-6">
        {brackets.map((b) =>
          rounds(b).length ? (
            <div key={b} className="flex gap-6 overflow-x-auto">
              {rounds(b).map((r) => (
                <div key={r} className="flex flex-col justify-around gap-3">
                  {d.matches
                    .filter((m) => m.bracket === b && m.round === r && !m.bye)
                    .map((m) => (
                      <div key={m.id} className={cn("w-64 rounded-xl border bg-card/80 p-3 text-lg", m.status === "live" && "border-emerald-500/60")}>
                        <div className="mb-1 text-xs uppercase text-muted-foreground">{matchLabel(tx, m.label)}</div>
                        {([0, 1] as const).map((i) => {
                          const id = m.slots[i].teamId;
                          const won = !!m.winnerId && m.winnerId === id;
                          const wins = m.maps.filter((x) => x.winnerId === id).length;
                          return (
                            <div key={i} className={cn("flex justify-between", won && "font-bold text-emerald-600 dark:text-emerald-400", !id && "text-muted-foreground")}>
                              <span className="truncate">{name(id)}</span>
                              <span className="font-mono">{m.maps.length ? (m.bestOf === 1 ? (i === 0 ? m.maps[0]!.score1 : m.maps[0]!.score2) : wins) : ""}</span>
                            </div>
                          );
                        })}
                        {m.status === "live" && (
                          <div className="mt-1 flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                            <Crosshair className="size-3" /> {tr("bracket.live")}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              ))}
            </div>
          ) : null,
        )}
      </div>
    </section>
  );
}
