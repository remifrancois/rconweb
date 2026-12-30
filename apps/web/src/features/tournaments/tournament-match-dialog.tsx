import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { GAMES, vetoMaps, type LaunchPlan, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCan, useServers } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";
import { VetoView } from "@/features/tournaments/match-dialog/veto-view";
import { LaunchView } from "@/features/tournaments/match-dialog/launch-view";
import { ResultView } from "@/features/tournaments/match-dialog/result-view";
import { ForfeitOrFix } from "@/features/tournaments/match-dialog/forfeit-or-fix";

export function TournamentMatchDialog({ t, match, onClose }: { t: TournamentRecord; match: TournamentMatch | null; onClose: () => void }) {
  const qc = useQueryClient();
  const canManage = useCan("tournaments.manage");
  const { data: servers = [] } = useServers();
  const { t: tr, tx } = useT();
  const teamName = (id: string | null) => t.teams.find((x) => x.id === id)?.name ?? tr("bracket.tbd");
  const refresh = (r: TournamentRecord) => qc.setQueryData(["tournament", t.id], r);

  const [serverId, setServerId] = useState("auto");
  const [bo1Map, setBo1Map] = useState("");
  const [plan, setPlan] = useState<LaunchPlan | null>(null);
  const [score, setScore] = useState({ map: "", score1: 0, score2: 0 });

  useEffect(() => {
    setPlan(null);
    setServerId("auto");
    setBo1Map("");
  }, [match?.id]);

  const m = match;
  const caps = GAMES[t.game].caps;
  const vetoDone = !!m?.veto && m.veto.done.length === m.veto.steps.length;
  const maps = m?.veto && vetoDone ? vetoMaps(m.veto) : bo1Map ? [bo1Map] : [];
  const nextMap = maps[m?.maps.length ?? 0];
  useEffect(() => {
    if (nextMap) setScore((s) => ({ ...s, map: nextMap }));
  }, [nextMap]);

  // Games without maps have no map to type: each game of the series is just "Game N".
  const gameNumber = m ? m.maps.length + 1 : 1;
  useEffect(() => {
    if (!caps.maps) setScore((s) => ({ ...s, map: `Game ${gameNumber}` }));
  }, [caps.maps, gameNumber, match?.id]);

  const opts = () => ({ serverId: serverId === "auto" ? undefined : Number(serverId), map: !m?.veto && bo1Map ? bo1Map : undefined });

  if (!m) return null;
  const [s1, s2] = m.slots;
  const wins = (slot: 0 | 1) => m.maps.filter((x) => x.winnerId === m.slots[slot].teamId).length;
  const server = m.serverId ? servers.find((s) => s.id === m.serverId) : null;

  return (
    <Dialog open={!!match} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {matchLabel(tx, m.label)} <Badge variant={m.status === "live" ? "default" : "outline"}>{tr(`tmatch.status.${m.status}`)}</Badge> <Badge variant="secondary">BO{m.bestOf}</Badge>
          </DialogTitle>
          <DialogDescription>
            {server ? tr("tmatch.server", { name: server.name }) : tr("tmatch.noServer")} · {t.name}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 rounded-xl border p-4">
          <div className={cn("text-right text-lg font-semibold", m.winnerId && m.winnerId === s1.teamId && "text-emerald-600 dark:text-emerald-400")}>{teamName(s1.teamId)}</div>
          <div className="font-mono text-3xl font-bold">
            {wins(0)} : {wins(1)}
          </div>
          <div className={cn("text-lg font-semibold", m.winnerId && m.winnerId === s2.teamId && "text-emerald-600 dark:text-emerald-400")}>{teamName(s2.teamId)}</div>
          {m.maps.length > 0 && (
            <div className="col-span-3 flex flex-wrap justify-center gap-2 text-xs">
              {m.maps.map((x, i) => (
                <span key={i} className="rounded bg-muted px-2 py-1 font-mono">
                  {x.map} {x.score1}-{x.score2}
                </span>
              ))}
            </div>
          )}
        </div>

        {m.status === "pending" && <p className="text-sm text-muted-foreground">{tr("tmatch.waiting")}</p>}

        {(m.status === "ready" || m.status === "live") && (
          <>
            {caps.maps && <VetoView t={t} m={m} teamName={teamName} bo1Map={bo1Map} setBo1Map={setBo1Map} refresh={refresh} />}
            {caps.tournamentLaunch ? (
              <LaunchView t={t} m={m} nextMap={nextMap} serverId={serverId} setServerId={setServerId} plan={plan} setPlan={setPlan} opts={opts} />
            ) : (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">{tr("tmatch.manualOnly", { game: GAMES[t.game].name })}</p>
            )}
            <ResultView t={t} m={m} teamName={teamName} score={score} setScore={setScore} refresh={refresh} />
          </>
        )}

        {m.status === "done" && canManage && !m.bye && (
          <ForfeitOrFix t={t} match={m} onSaved={refresh} />
        )}
      </DialogContent>
    </Dialog>
  );
}
