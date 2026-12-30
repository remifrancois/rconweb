import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Play, RefreshCw, Trash2 } from "lucide-react";
import { GAMES, PLUGIN_LABELS, joinUrl, isCounterStrike } from "@rcon/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MapImage } from "@/components/map-image";
import { GameBadge, PingText, PlayerBar, StatusDot } from "@/components/shared/server-bits";
import { ServerFormDialog } from "@/features/servers/server-form-dialog";
import { LogsToggle } from "@/features/servers/logs-toggle";
import { useLive } from "@/features/servers/hooks";
import { prettyMap } from "@/lib/maps";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function ServerHeader({ server }: { server: ServerView }) {
  const id = server.id;
  const canManage = useCan("servers.manage");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const live = useLive(id);
  const { t } = useT();
  const info = server.status?.info;
  const module = GAMES[server.game];
  const join = joinUrl(server.game, server.host, server.port);

  const refresh = useMutation({
    mutationFn: () => api.refresh(id),
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteServer(id),
    onSuccess: () => {
      toast.success(t("servers.removed"));
      void qc.invalidateQueries({ queryKey: ["servers"] });
      navigate("/");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Card className="group py-4">
      <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5">
        <div className="min-w-[min(100%,18rem)] flex-1">
          <div className="flex items-center gap-2">
            <StatusDot status={server.status} />
            <h1 className="truncate text-xl font-semibold tracking-tight">{server.name}</h1>
            <GameBadge game={server.game} />
            {server.group && <Badge variant="secondary">{server.group}</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="font-mono">
              {server.host}:{server.port}
            </span>
            {info?.name && <span className="truncate">{info.name}</span>}
            {module.plugins.length > 1 && <span>{server.adminPlugin === "none" ? t("servers.pluginNone") : PLUGIN_LABELS[server.adminPlugin]}</span>}
            {info?.version && <span className="font-mono text-xs">v{info.version}</span>}
          </div>
        </div>
        {info ? (
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            {module.caps.maps && info.map && (
              <div className="flex items-center gap-3">
                <MapImage game={server.game} map={info.map} className="size-14 shrink-0 rounded-md border" />
                <div>
                  <div className="text-xs text-muted-foreground">{t("servers.map")}</div>
                  <div className="font-medium">{prettyMap(info.map, server.game)}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{info.map}</div>
                </div>
              </div>
            )}
            <div className="w-32">
              <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{t("servers.ping")}</div>
              <PingText ping={server.status?.ping} />
            </div>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">{server.status?.error ?? t("servers.offline")}</span>
        )}
        <div className="flex items-center gap-1.5">
          {module.caps.logs && <LogsToggle serverId={server.id} overRcon={!isCounterStrike(server.game)} enabled={!!live.data?.logsEnabled} lastLogAt={live.data?.lastLogAt ?? null} disabled={!server.hasPassword} />}
          <Button variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
            {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {t("common.refresh")}
          </Button>
          {join && (
            <Button variant="outline" size="sm" asChild>
              <a href={join}>
                <Play /> {t("servers.join")}
              </a>
            </Button>
          )}
          {canManage && (
            <>
              <ServerFormDialog
                server={server}
                trigger={
                  <Button variant="outline" size="icon-sm" aria-label={t("servers.edit")}>
                    <Pencil />
                  </Button>
                }
              />
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label={t("servers.delete")}>
                    <Trash2 />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("servers.removeTitle", { name: server.name })}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("servers.removeText")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
                      {t("common.remove")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
