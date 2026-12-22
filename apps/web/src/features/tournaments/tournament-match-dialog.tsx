import { MapImage } from "@/components/map-image";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Ban, Check, Eye, Loader2, Play, Rocket, Save } from "lucide-react";
import { vetoMaps, type LaunchPlan, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";

export function TournamentMatchDialog({ t, match, onClose }: { t: TournamentRecord; match: TournamentMatch | null; onClose: () => void }) {
  const qc = useQueryClient();
  const canOperate = useCan("operator");
  const isAdmin = useCan("admin");
  const { data: servers = [] } = useServers();
  const { t: tr, tx } = useT();
  const teamName = (id: string | null) => t.teams.find((x) => x.id === id)?.name ?? tr("bracket.tbd");
  const refresh = (r: TournamentRecord) => qc.setQueryData(["tournament", t.id], r);
  const err = (e: unknown) => toast.error((e as Error).message);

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
  const vetoDone = !!m?.veto && m.veto.done.length === m.veto.steps.length;
  const maps = m?.veto && vetoDone ? vetoMaps(m.veto) : bo1Map ? [bo1Map] : [];
  const nextMap = maps[m?.maps.length ?? 0];
  useEffect(() => {
    if (nextMap) setScore((s) => ({ ...s, map: nextMap }));
  }, [nextMap]);

  const opts = () => ({ serverId: serverId === "auto" ? undefined : Number(serverId), map: !m?.veto && bo1Map ? bo1Map : undefined });
  const vetoStart = useMutation({ mutationFn: () => api.vetoStart(t.id, m!.id), onSuccess: refresh, onError: err });
  const veto = useMutation({ mutationFn: (v: { team: 0 | 1; map: string }) => api.veto(t.id, m!.id, v.team, v.map), onSuccess: refresh, onError: err });
  const preview = useMutation({ mutationFn: () => api.launchPlan(t.id, m!.id, opts()), onSuccess: setPlan, onError: err });
  const launch = useMutation({
    mutationFn: () => api.launch(t.id, m!.id, opts()),
    onSuccess: (r) => {
      toast.success(tr("tmatch.started", { server: servers.find((s) => s.id === r.plan.serverId)?.name ?? tr("tmatch.serverFallback"), map: r.plan.map }));
      void qc.invalidateQueries({ queryKey: ["tournament", t.id] });
      setPlan(null);
    },
    onError: err,
  });
  const record = useMutation({ mutationFn: () => api.mapResult(t.id, m!.id, score), onSuccess: (r) => (refresh(r), toast.success(tr("tmatch.resultSaved"))), onError: err });

  if (!m) return null;
  const [s1, s2] = m.slots;
  const step = m.veto && !vetoDone ? m.veto.steps[m.veto.done.length] : null;
  const used = new Set(m.veto?.done.map((d) => d.map) ?? []);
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
            {/* ---------------------------------------------------------- veto */}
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

            {/* ---------------------------------------------------------- start game */}
            <section className="grid gap-2">
              <h3 className="text-sm font-medium">{nextMap ? tr("tmatch.startMap", { n: m.maps.length + 1, map: nextMap }) : tr("tmatch.startGame")}</h3>
              <div className="flex flex-wrap items-end gap-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">{tr("overview.server")}</Label>
                  <Select value={serverId} onValueChange={(v) => (setServerId(v), setPlan(null))}>
                    <SelectTrigger className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">{tr("tmatch.firstFree")}</SelectItem>
                      {servers
                        .filter((s) => s.game === t.game && t.settings.serverIds.includes(s.id))
                        .map((s) => (
                          <SelectItem key={s.id} value={String(s.id)}>
                            {s.name} {s.status?.online ? "" : tr("tmatch.offline")}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button variant="outline" disabled={!canOperate || !nextMap || preview.isPending} onClick={() => preview.mutate()}>
                  {preview.isPending ? <Loader2 className="animate-spin" /> : <Eye />} {tr("tmatch.preview")}
                </Button>
                <Button disabled={!canOperate || !nextMap || launch.isPending} onClick={() => launch.mutate()}>
                  {launch.isPending ? <Loader2 className="animate-spin" /> : <Rocket />} {tr("tmatch.launch")}
                </Button>
              </div>
              {!nextMap && <p className="text-xs text-muted-foreground">{m.bestOf === 1 ? tr("tmatch.finishVetoOrPick") : tr("tmatch.finishVeto")}</p>}
              {plan && <PlanView plan={plan} serverName={servers.find((s) => s.id === plan.serverId)?.name ?? `#${plan.serverId}`} />}
            </section>

            {/* ---------------------------------------------------------- result */}
            <section className="grid gap-2">
              <h3 className="text-sm font-medium">{tr("tmatch.resultTitle")}</h3>
              <p className="text-xs text-muted-foreground">
                {t.settings.autoAdvance ? tr("tmatch.resultHelp") : tr("tmatch.resultHelpNoAuto")}
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">{tr("servers.map")}</Label>
                  <Input className="w-36" value={score.map} onChange={(e) => setScore({ ...score, map: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{teamName(s1.teamId)}</Label>
                  <Input className="w-20" type="number" min={0} value={score.score1} onChange={(e) => setScore({ ...score, score1: Number(e.target.value) })} />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{teamName(s2.teamId)}</Label>
                  <Input className="w-20" type="number" min={0} value={score.score2} onChange={(e) => setScore({ ...score, score2: Number(e.target.value) })} />
                </div>
                <Button variant="secondary" disabled={!canOperate || !score.map || record.isPending} onClick={() => record.mutate()}>
                  <Save /> {tr("tmatch.saveResult")}
                </Button>
              </div>
            </section>
          </>
        )}

        {m.status === "done" && isAdmin && !m.bye && (
          <ForfeitOrFix t={t} match={m} onSaved={refresh} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PlanView({ plan, serverName }: { plan: LaunchPlan; serverName: string }) {
  const { t } = useT();
  return (
    <div className="grid gap-2 rounded-xl border bg-zinc-950 p-3">
      <div className="flex items-center gap-2 text-sm text-zinc-300">
        <Play className="size-4 text-emerald-400" /> {t("tmatch.planOn")} <span className="font-semibold text-zinc-100">{serverName}</span>
        {t("tmatch.planMap", { n: plan.mapIndex + 1, map: plan.map })}
      </div>
      {plan.warnings.map((w) => (
        <Alert key={w} className="border-amber-500/30 bg-amber-500/5 py-2 text-zinc-200">
          <AlertTriangle className="text-amber-400" />
          <AlertDescription className="text-xs">{w}</AlertDescription>
        </Alert>
      ))}
      <ol className="grid gap-2">
        {plan.steps.map((s, i) => (
          <li key={i} className="grid gap-1">
            <span className="text-xs font-medium text-zinc-400">
              {i + 1}. {s.label}
            </span>
            <pre className="max-h-32 overflow-auto rounded bg-black/40 px-2 py-1 font-mono text-[11px] leading-relaxed text-zinc-300">{s.commands.join("\n")}</pre>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ForfeitOrFix({ t, match, onSaved }: { t: TournamentRecord; match: TournamentMatch; onSaved: (r: TournamentRecord) => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(match.maps.map((x) => ({ ...x })));
  const { t: tr } = useT();
  const fix = useMutation({
    mutationFn: () =>
      api.seriesResult(
        t.id,
        match.id,
        rows.map((r) => ({ ...r, winnerId: r.score1 > r.score2 ? match.slots[0].teamId : r.score2 > r.score1 ? match.slots[1].teamId : null })),
      ),
    onSuccess: (r) => {
      onSaved(r);
      toast.success(tr("tmatch.corrected"));
      setOpen(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!open)
    return (
      <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setOpen(true)}>
        <Ban /> {tr("tmatch.correct")}
      </Button>
    );
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <Input className="w-36" value={r.map} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, map: e.target.value } : x)))} />
          <Input className="w-20" type="number" value={r.score1} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, score1: Number(e.target.value) } : x)))} />
          <Input className="w-20" type="number" value={r.score2} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, score2: Number(e.target.value) } : x)))} />
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => setRows([...rows, { map: "forfeit", score1: 0, score2: 0, winnerId: null }])}>
          {tr("tmatch.addMap")}
        </Button>
        <Button size="sm" onClick={() => fix.mutate()} disabled={fix.isPending}>
          {tr("tmatch.saveCorrection")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{tr("tmatch.correctHelp")}</p>
    </div>
  );
}
