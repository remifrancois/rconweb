import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, HardDrive, Plus, Trash2 } from "lucide-react";
import { type AgentBundle } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n";
import { type AgentRow, call, err, downloadBundle } from "@/features/agents/agent-utils";
import { InstanceRow } from "@/features/agents/instance-row";
import { InstanceDialog } from "@/features/agents/instance-dialog";

export function AgentCard({ row }: { row: AgentRow }) {
  const qc = useQueryClient();
  const a = row.agent;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["agents"] });
  const { t } = useT();
  const reissue = useMutation({ mutationFn: () => call<{ bundle: AgentBundle }>("POST", `/api/agents/${a.id}/bundle`, {}), onSuccess: (r) => downloadBundle(r.bundle), onError: err });
  const del = useMutation({ mutationFn: () => call("DELETE", `/api/agents/${a.id}`), onSuccess: refresh, onError: err });
  const steamcmd = useMutation({ mutationFn: () => call("POST", `/api/agents/${a.id}/steamcmd`, {}), onSuccess: () => toast.success(t("agents.steamcmdStarted")), onError: err });

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <CardTitle className="text-base">{a.name}</CardTitle>
          <span className="font-mono text-xs text-muted-foreground">{a.url}</span>
          {row.info ? <Badge>{t("agents.online")}</Badge> : <Badge variant="destructive">{t("agents.unreachable")}</Badge>}
          <div className="ml-auto flex gap-1.5">
            {row.info && !row.info.steamcmd && (
              <Button size="sm" variant="secondary" onClick={() => steamcmd.mutate()}>
                <Download /> {t("agents.installSteamcmd")}
              </Button>
            )}
            <InstanceDialog
              agentId={a.id}
              trigger={
                <Button size="sm" variant="outline" disabled={!row.info}>
                  <Plus /> {t("overview.server")}
                </Button>
              }
            />
            <Button size="sm" variant="ghost" onClick={() => reissue.mutate()}>
              {t("agents.newCert")}
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={t("agents.remove")} onClick={() => confirm(t("agents.removeConfirm", { name: a.name })) && del.mutate()}>
              <Trash2 />
            </Button>
          </div>
        </div>
        <CardDescription>
          {row.info
            ? `${row.info.hostname} · ${row.info.platform}/${row.info.arch} · ${t("agents.agentVersion", { v: row.info.version })} · SteamCMD ${row.info.steamcmd ? t("agents.ready") : t("agents.missing")}`
            : row.error}
        </CardDescription>
      </CardHeader>
      {row.info && (
        <CardContent className="grid gap-2">
          {row.info.instances.length === 0 && <p className="text-sm text-muted-foreground">{t("agents.noInstance")}</p>}
          {row.info.instances.map((i) => (
            <InstanceRow key={i.id} agentId={a.id} inst={i} />
          ))}
        </CardContent>
      )}
    </Card>
  );
}
