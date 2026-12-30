import { useState } from "react";
import { useParams } from "react-router";
import { Info, KeyRound, ShieldAlert } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ServerHeader } from "@/features/servers/server-header";
import { ConsolePanel } from "@/features/servers/tabs/console-panel";
import { PlayersPanel } from "@/features/servers/tabs/players-panel";
import { ActionsPanel } from "@/features/servers/tabs/actions-panel";
import { MapsPanel } from "@/features/servers/tabs/maps-panel";
import { useMatch } from "@/features/servers/hooks";
import { MatchPanel } from "@/features/servers/tabs/match-panel";
import { ChatPanel } from "@/features/servers/tabs/chat-panel";
import { BansPanel } from "@/features/servers/tabs/bans-panel";
import { OverviewPanel } from "@/features/servers/tabs/overview-panel";
import { RankPanel } from "@/features/rank/rank-panel";
import { PluginsPanel } from "@/features/servers/tabs/plugins-panel";
import { AdminPluginPanel } from "@/features/servers/tabs/admin/admin-plugin-panel";
import { useServer, useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function ServerPage() {
  const canModerate = useCan("players.moderate");
  const id = Number(useParams().id);
  const { data: server, isLoading, error } = useServer(id);
  const match = useMatch(id);
  const [tab, setTab] = useState("overview");
  const { t } = useT();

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
  const caps = game.caps;

  const hasAdminTab = caps.rcon && ((server.adminPlugin === "amxmodx" && server.game === "cs16") || server.adminPlugin === "sourcemod");
  const notes = game.hints.filter((h): h is "ql-rcon" | "ut-webadmin" => h === "ql-rcon" || h === "ut-webadmin");

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <ServerHeader server={server} />

      {caps.rcon && !server.hasPassword && (
        <Alert>
          <KeyRound />
          <AlertDescription>{t("servers.noPassword")}</AlertDescription>
        </Alert>
      )}
      {notes.map((h) => (
        <Alert key={h}>
          <Info />
          <AlertDescription>{t(h === "ql-rcon" ? "servers.hint.qlRcon" : "servers.hint.utWebadmin")}</AlertDescription>
        </Alert>
      ))}
      {server.game === "cs16" && (
        <Alert>
          <ShieldAlert />
          <AlertDescription>
            {t("servers.cs16Warning")}
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap group-data-horizontal/tabs:h-auto *:h-[26px]">
          <TabsTrigger value="overview">{t("serverTabs.overview")}</TabsTrigger>
          {caps.console && <TabsTrigger value="console">{t("serverTabs.console")}</TabsTrigger>}
          {caps.match && (
            <TabsTrigger value="match">
              {t("serverTabs.match")}
              {match.data && match.data.phase !== "ended" && <span className="ml-1 size-1.5 rounded-full bg-emerald-500" />}
            </TabsTrigger>
          )}
          {caps.logs && <TabsTrigger value="chat">{t("serverTabs.chat")}</TabsTrigger>}
          {caps.players && <TabsTrigger value="players">{t("serverTabs.players")}</TabsTrigger>}
          {caps.quickActions && <TabsTrigger value="actions">{t("serverTabs.actions")}</TabsTrigger>}
          {caps.changeMap && <TabsTrigger value="maps">{t("serverTabs.maps")}</TabsTrigger>}
          {caps.ban && canModerate && <TabsTrigger value="bans">{t("serverTabs.bans")}</TabsTrigger>}
          {hasAdminTab && <TabsTrigger value="admin">{t("admin.tab", { plugin: server.adminPlugin === "amxmodx" ? "AMX" : "SourceMod" })}</TabsTrigger>}
          {caps.rcon && server.adminPlugin !== "none" && <TabsTrigger value="metamod">{t("plg.metaTab")}</TabsTrigger>}
          {server.adminPlugin === "amxmodx" && server.game === "cs16" && <TabsTrigger value="amxx">{t("plg.amxTab")}</TabsTrigger>}
          {caps.rank && <TabsTrigger value="rank">{t("serverTabs.rank")}</TabsTrigger>}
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
        {hasAdminTab && (
          <TabsContent value="admin" className="mt-3">
            <AdminPluginPanel serverId={server.id} game={server.game} plugin={server.adminPlugin} />
          </TabsContent>
        )}
        <TabsContent value="maps" className="mt-3">
          <MapsPanel serverId={server.id} serverName={server.name} game={server.game} currentMap={info?.map} />
        </TabsContent>
      </Tabs>
      <p className="text-center text-xs text-muted-foreground">{game.name} · {t(`protocol.${game.protocol}`)}</p>
    </div>
  );
}
