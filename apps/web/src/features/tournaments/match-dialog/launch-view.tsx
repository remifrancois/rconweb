import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Eye, Loader2, Play, Rocket } from "lucide-react";
import { type LaunchPlan, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { err } from "@/features/tournaments/match-dialog/utils";

export function LaunchView({ t, m, nextMap, serverId, setServerId, plan, setPlan, opts }: {
  t: TournamentRecord;
  m: TournamentMatch;
  nextMap: string | undefined;
  serverId: string;
  setServerId: (v: string) => void;
  plan: LaunchPlan | null;
  setPlan: (p: LaunchPlan | null) => void;
  opts: () => { serverId: number | undefined; map: string | undefined };
}) {
  const qc = useQueryClient();
  const canOperate = useCan("tournaments.run");
  const { data: servers = [] } = useServers();
  const { t: tr } = useT();
  const preview = useMutation({ mutationFn: () => api.launchPlan(t.id, m.id, opts()), onSuccess: setPlan, onError: err });
  const launch = useMutation({
    mutationFn: () => api.launch(t.id, m.id, opts()),
    onSuccess: (r) => {
      toast.success(tr("tmatch.started", { server: servers.find((s) => s.id === r.plan.serverId)?.name ?? tr("tmatch.serverFallback"), map: r.plan.map }));
      void qc.invalidateQueries({ queryKey: ["tournament", t.id] });
      setPlan(null);
    },
    onError: err,
  });
  return (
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

