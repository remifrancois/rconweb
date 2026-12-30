import { MapImage } from "@/components/map-image";
import { useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { vetoMaps, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { err } from "@/features/tournaments/match-dialog/utils";

export function VetoView({ t, m, teamName, bo1Map, setBo1Map, refresh }: {
  t: TournamentRecord;
  m: TournamentMatch;
  teamName: (id: string | null) => string;
  bo1Map: string;
  setBo1Map: (v: string) => void;
  refresh: (r: TournamentRecord) => void;
}) {
  const canOperate = useCan("tournaments.run");
  const { t: tr } = useT();
  const vetoDone = !!m.veto && m.veto.done.length === m.veto.steps.length;
  const step = m.veto && !vetoDone ? m.veto.steps[m.veto.done.length] : null;
  const used = new Set(m.veto?.done.map((d) => d.map) ?? []);
  const vetoStart = useMutation({ mutationFn: () => api.vetoStart(t.id, m.id), onSuccess: refresh, onError: err });
  const veto = useMutation({ mutationFn: (v: { team: 0 | 1; map: string }) => api.veto(t.id, m.id, v.team, v.map), onSuccess: refresh, onError: err });
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">{tr("tmatch.vetoTitle")}</h3>
      {!m.veto ? (
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="secondary" disabled={!canOperate || m.status !== "ready" || vetoStart.isPending} onClick={() => vetoStart.mutate()}>
            {tr("tmatch.startVeto")}
          </Button>
          {m.bestOf === 1 && (
            <>
              <span className="text-xs text-muted-foreground">{tr("tmatch.orPick")}</span>
              <Select value={bo1Map} onValueChange={setBo1Map}>
                <SelectTrigger className="w-44">
                  <SelectValue placeholder={tr("servers.map")} />
                </SelectTrigger>
                <SelectContent>
                  {t.options.mapPool.map((x) => (
                    <SelectItem key={x} value={x}>
                      {x}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
      ) : (
        <>
          {step && (
            <p className="text-sm">
              <span className="font-semibold">{teamName(m.slots[step.team ?? 0].teamId)}</span> {step.action === "ban" ? tr("tmatch.bans") : tr("tmatch.picks")}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {m.veto.pool.map((map) => {
              const d = m.veto!.done.find((x) => x.map === map);
              return (
                <button
                  key={map}
                  type="button"
                  disabled={!canOperate || !step || used.has(map) || veto.isPending}
                  onClick={() => step && step.team !== null && veto.mutate({ team: step.team, map })}
                  className={cn(
                    "group relative flex h-20 flex-col items-start justify-end overflow-hidden rounded-lg border p-2 text-left text-sm text-white transition",
                    !d && step && "hover:border-primary",
                    d?.action === "ban" && "opacity-40 line-through",
                    (d?.action === "pick" || d?.action === "decider") && "border-white ring-2 ring-white",
                  )}
                >
                  <MapImage game={t.game} map={map} className="absolute inset-0" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                  <span className="relative text-[10px] uppercase text-white/70">
                    {d ? `${tr(`tmatch.veto.${d.action}`)}${d.team !== null ? ` · ${teamName(m.slots[d.team].teamId)}` : ""}` : ""}
                  </span>
                  <span className="relative font-medium">{map}</span>
                </button>
              );
            })}
          </div>
          {vetoDone && (
            <p className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
              <Check className="size-4" /> {tr("tmatch.maps", { maps: vetoMaps(m.veto).join(", ") })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

