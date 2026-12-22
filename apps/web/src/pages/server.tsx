import { MapImage } from "@/components/map-image";
import { prettyMap } from "@/lib/maps";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Play, RefreshCw, Trash2, KeyRound, ShieldAlert, Radio } from "lucide-react";
import { GAMES, PLUGIN_LABELS, steamJoinUrl } from "@rcon/shared";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ServerFormDialog } from "@/components/server-form-dialog";
import { GameBadge, PingText, PlayerBar, StatusDot } from "@/components/server-bits";
import { ConsolePanel } from "@/components/console-panel";
import { PlayersPanel } from "@/components/players-panel";
import { ActionsPanel } from "@/components/actions-panel";
import { MapsPanel } from "@/components/maps-panel";
import { MatchPanel, useLive, useMatch } from "@/components/match-panel";
import { ChatPanel } from "@/components/chat-panel";
import { BansPanel } from "@/components/bans-panel";
import { OverviewPanel, RankPanel } from "@/components/overview-panel";
import { PluginsPanel } from "@/components/plugins-panel";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useCan, useServer } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function ServerPage() {
  const id = Number(useParams().id);
  const { data: server, isLoading, error } = useServer(id);
  const isAdmin = useCan("admin");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const live = useLive(id);
  const match = useMatch(id);
  const [tab, setTab] = useState("overview");
  const { t } = useT();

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

  if (isLoading) return <Skeleton className="mx-auto h-40 max-w-7xl rounded-xl" />;
  if (error || !server) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-xl">
        <AlertDescription>{(error as Error | null)?.message ?? t("servers.notFound")}</AlertDescription>
      </Alert>
    );
  }

  const info = server.status?.info;
  const game = GAMES[server.game];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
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
              <span>{server.adminPlugin === "none" ? t("servers.pluginNone") : PLUGIN_LABELS[server.adminPlugin]}</span>
              {info?.version && <span className="font-mono text-xs">v{info.version}</span>}
            </div>
          </div>
          {info ? (
            <div className="flex items-center gap-8">
              <div className="flex items-center gap-3">
                <MapImage game={server.game} map={info.map} className="size-14 shrink-0 rounded-md border" />
                <div>
                <div className="text-xs text-muted-foreground">{t("servers.map")}</div>
                <div className="font-medium">{prettyMap(info.map)}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{info.map}</div>
                </div>
              </div>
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
            <LogsToggle serverId={server.id} enabled={!!live.data?.logsEnabled} lastLogAt={live.data?.lastLogAt ?? null} disabled={!server.hasPassword} />
            <Button variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
              {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {t("common.refresh")}
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={steamJoinUrl(server.host, server.port)}>
                <Play /> {t("servers.join")}
              </a>
            </Button>
            {isAdmin && (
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

      {!server.hasPassword && (
        <Alert>
          <KeyRound />
          <AlertDescription>{t("servers.noPassword")}</AlertDescription>
        </Alert>
      )}
      {server.game === "cs16" && (
        <Alert>
          <ShieldAlert />
          <AlertDescription>
            {t("servers.cs16Warning")}
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">{t("serverTabs.overview")}</TabsTrigger>
          <TabsTrigger value="console">{t("serverTabs.console")}</TabsTrigger>
          <TabsTrigger value="match">
            {t("serverTabs.match")}
            {match.data && match.data.phase !== "ended" && <span className="ml-1 size-1.5 rounded-full bg-emerald-500" />}
          </TabsTrigger>
          <TabsTrigger value="chat">{t("serverTabs.chat")}</TabsTrigger>
          <TabsTrigger value="players">{t("serverTabs.players")}</TabsTrigger>
          <TabsTrigger value="actions">{t("serverTabs.actions")}</TabsTrigger>
          <TabsTrigger value="maps">{t("serverTabs.maps")}</TabsTrigger>
          <TabsTrigger value="bans">{t("serverTabs.bans")}</TabsTrigger>
          {server.adminPlugin !== "none" && <TabsTrigger value="metamod">{t("plg.metaTab")}</TabsTrigger>}
          {server.adminPlugin === "amxmodx" && server.game === "cs16" && <TabsTrigger value="amxx">{t("plg.amxTab")}</TabsTrigger>}
          <TabsTrigger value="rank">{t("serverTabs.rank")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-3">
          <OverviewPanel server={server} onOpenTab={setTab} />
        </TabsContent>
        <TabsContent value="metamod" className="mt-3">
          <PluginsPanel serverId={server.id} kind="meta" />
        </TabsContent>
        <TabsContent value="amxx" className="mt-3">
          <PluginsPanel serverId={server.id} kind="amxx" />
        </TabsContent>
        <TabsContent value="rank" className="mt-3">
          <RankPanel server={server} />
        </TabsContent>
        <TabsContent value="match" className="mt-3">
          <MatchPanel server={server} />
        </TabsContent>
        <TabsContent value="chat" className="mt-3">
          <ChatPanel serverId={server.id} />
        </TabsContent>
        <TabsContent value="bans" className="mt-3">
          <BansPanel server={server} />
        </TabsContent>
        <TabsContent value="console" className="mt-3">
          <ConsolePanel serverId={server.id} game={server.game} />
        </TabsContent>
        <TabsContent value="players" className="mt-3">
          <PlayersPanel server={server} />
        </TabsContent>
        <TabsContent value="actions" className="mt-3">
          <ActionsPanel serverId={server.id} game={server.game} plugin={server.adminPlugin} />
        </TabsContent>
        <TabsContent value="maps" className="mt-3">
          <MapsPanel serverId={server.id} game={server.game} currentMap={info?.map} />
        </TabsContent>
      </Tabs>
      <p className="text-center text-xs text-muted-foreground">{game.name} · RCON {game.rconProtocol === "goldsrc-udp" ? "GoldSrc UDP" : "Source TCP"}</p>
    </div>
  );
}

function LogsToggle({ serverId, enabled, lastLogAt, disabled }: { serverId: number; enabled: boolean; lastLogAt: string | null; disabled: boolean }) {
  const canOperate = useCan("operator");
  const qc = useQueryClient();
  const { t, formatTime } = useT();
  const toggle = useMutation({
    mutationFn: (on: boolean) => api.setLogs(serverId, on),
    onSuccess: (r, on) => {
      if (r.ok) toast.success(on ? t("servers.logsOn") : t("servers.logsOff"));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
      void qc.invalidateQueries({ queryKey: ["live", serverId] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const fresh = lastLogAt && Date.now() - new Date(lastLogAt).getTime() < 120_000;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <label className="mr-1 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs">
          <Radio className={cn("size-3.5", enabled ? (fresh ? "text-emerald-500" : "text-amber-500") : "text-muted-foreground")} />
          {t("overview.liveLogs")}
          <Switch checked={enabled} disabled={!canOperate || disabled || toggle.isPending} onCheckedChange={(v) => toggle.mutate(v)} />
        </label>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        {t("servers.logsTooltip")}
        {enabled && <span className="block">{lastLogAt ? t("servers.lastLine", { time: formatTime(lastLogAt) }) : t("servers.noLineYet")}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
