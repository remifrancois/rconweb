import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link2, Play, RotateCcw, Square, Trash2, Wrench } from "lucide-react";
import { type AgentInstance } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GameBadge } from "@/components/shared/server-bits";
import { useT } from "@/lib/i18n";
import { type InstanceAction, ACTION_DONE, call, err } from "@/features/agents/agent-utils";
import { InstanceDialog } from "@/features/agents/instance-dialog";
import { ConsoleDialog } from "@/features/agents/console-dialog";
import { FilesDialog } from "@/features/agents/files-dialog";

export function InstanceRow({ agentId, inst }: { agentId: string; inst: AgentInstance }) {
  const qc = useQueryClient();
  const base = `/api/agents/${agentId}/instances/${inst.id}`;
  const { t, tp } = useT();
  const act = useMutation({
    mutationFn: (action: InstanceAction) => call("POST", `${base}/${action}`, {}),
    onSuccess: (_r, action) => {
      toast.success(t("players.actionDone", { action: t(ACTION_DONE[action]), name: inst.name }));
      void qc.invalidateQueries({ queryKey: ["agents"] });
    },
    onError: err,
  });
  const link = useMutation({
    mutationFn: () => call<{ restartNeeded: boolean }>("POST", `${base}/link`, {}),
    onSuccess: (r) => {
      toast.success(r.restartNeeded ? t("agents.linkedRestart") : t("agents.linked"));
      void qc.invalidateQueries({ queryKey: ["servers"] });
    },
    onError: err,
  });
  const del = useMutation({ mutationFn: () => call("DELETE", `${base}?files=false`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["agents"] }), onError: err });
  const s = inst.status;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
      <span className={`size-2 rounded-full ${s.running ? "bg-emerald-500" : "bg-muted-foreground"}`} />
      <span className="font-medium">{inst.name}</span>
      <GameBadge game={inst.game} />
      <span className="font-mono text-xs text-muted-foreground">
        :{inst.port} · {inst.map} · {tp("agents.slots", inst.maxPlayers)}
      </span>
      {!s.installed && <Badge variant="outline">{t("agents.notInstalled")}</Badge>}
      {s.restarts > 0 && <Badge variant="outline">{tp("agents.restarts", s.restarts)}</Badge>}
      {s.lastExit && !s.running && <span className="text-xs text-muted-foreground">{t("agents.exit", { code: s.lastExit.code ?? s.lastExit.signal ?? "" })}</span>}
      <div className="ml-auto flex flex-wrap gap-1">
        <Button size="xs" variant="outline" disabled={act.isPending} onClick={() => act.mutate(s.installed ? "update" : "install")}>
          <Wrench /> {s.installed ? t("agents.update") : t("agents.install")}
        </Button>
        {s.running ? (
          <>
            <Button size="xs" variant="outline" onClick={() => act.mutate("restart")}>
              <RotateCcw /> {t("agents.restart")}
            </Button>
            <Button size="xs" variant="outline" onClick={() => act.mutate("stop")}>
              <Square /> {t("agents.stop")}
            </Button>
          </>
        ) : (
          <Button size="xs" disabled={!s.installed} onClick={() => act.mutate("start")}>
            <Play /> {t("agents.start")}
          </Button>
        )}
        <ConsoleDialog base={base} name={inst.name} />
        <FilesDialog base={base} name={inst.name} disabled={!s.installed} />
        <Button size="xs" variant="outline" disabled={!s.installed || link.isPending} onClick={() => link.mutate()}>
          <Link2 /> {t("agents.addToPanel")}
        </Button>
        <InstanceDialog
          agentId={agentId}
          inst={inst}
          trigger={
            <Button size="xs" variant="ghost">
              {t("common.edit")}
            </Button>
          }
        />
        <Button size="icon-xs" variant="ghost" aria-label={t("agents.removeServer")} disabled={s.running} onClick={() => confirm(t("agents.removeServerConfirm", { name: inst.name })) && del.mutate()}>
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}
