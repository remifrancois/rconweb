import { MapImage } from "@/components/map-image";
import { prettyMap } from "@/lib/maps";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Plus, Server, Users, Wifi, WifiOff, Bot, Play, Compass } from "lucide-react";
import { GAMES, joinUrl } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { IntroDialog } from "@/features/intro/intro-dialog";
import { introSeen, markIntroSeen } from "@/features/intro/intro-seen";
import { ServerFormDialog } from "@/features/servers/server-form-dialog";
import { GameBadge, PingText, PlayerBar, StatusDot } from "@/components/shared/server-bits";
import { useCan, useServers } from "@/lib/hooks";
import type { ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function DashboardPage() {
  const { data: servers, isLoading } = useServers();
  const canManage = useCan("servers.manage");
  // The guide offers all three starts: a server, a tournament, a LAN event.
  const canStart = [canManage, useCan("tournaments.manage"), useCan("lan.manage")].every(Boolean);
  const { t } = useT();
  const [introOpen, setIntroOpen] = useState(false);

  // Shown by itself once, on a panel with nothing in it yet. The "Get started" button opens it again.
  const firstRun = canStart && servers?.length === 0;
  useEffect(() => {
    if (firstRun && !introSeen()) setIntroOpen(true);
  }, [firstRun]);
  const onIntroChange = (open: boolean) => {
    if (!open) markIntroSeen();
    setIntroOpen(open);
  };

  const online = servers?.filter((s) => s.status?.online) ?? [];
  const players = online.reduce((n, s) => n + (s.status?.info?.players ?? 0) - (s.status?.info?.bots ?? 0), 0);
  const bots = online.reduce((n, s) => n + (s.status?.info?.bots ?? 0), 0);

  return (
    <div className="mx-auto grid max-w-7xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.dashboard")}</h1>
          <p className="text-sm text-muted-foreground">{t("dashboard.subtitle")}</p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {canStart && (
              <Button variant="outline" onClick={() => setIntroOpen(true)}>
                <Compass /> {t("intro.open")}
              </Button>
            )}
            <ServerFormDialog
              trigger={
                <Button>
                  <Plus /> {t("servers.add")}
                </Button>
              }
            />
            <IntroDialog open={introOpen} onOpenChange={onIntroChange} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={Server} label={t("common.servers")} value={servers?.length ?? 0} />
        <Stat icon={Wifi} label={t("dashboard.online")} value={online.length} />
        <Stat icon={Users} label={t("dashboard.players")} value={players} />
        <Stat icon={Bot} label={t("dashboard.bots")} value={bots} />
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : servers?.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {servers.map((s) => (
            <ServerCard key={s.id} server={s} />
          ))}
        </div>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Server className="size-8 text-muted-foreground" />
            <div>
              <p className="font-medium">{t("dashboard.emptyTitle")}</p>
              <p className="text-sm text-muted-foreground">{t("dashboard.emptyText")}</p>
            </div>
            {canManage && (
              <ServerFormDialog
                trigger={
                  <Button>
                    <Plus /> {t("dashboard.addFirst")}
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Server; label: string; value: number }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-center gap-3 px-4">
        <div className="flex size-9 items-center justify-center rounded-lg bg-muted">
          <Icon className="size-4 text-muted-foreground" />
        </div>
        <div>
          <div className="text-xl font-semibold tabular-nums">{value}</div>
          <div className="text-xs text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function ServerCard({ server: s }: { server: ServerView }) {
  const info = s.status?.info;
  const { t } = useT();
  const hasMaps = GAMES[s.game].caps.maps;
  const join = joinUrl(s.game, s.host, s.port);
  return (
    <Card className="group relative gap-3 overflow-hidden pt-0 transition-colors hover:border-primary/60">
      <div className="relative h-28 border-b">
        <MapImage game={s.game} map={info?.map} className="size-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/10 to-transparent" />
        <div className="absolute bottom-2 left-4 text-lg leading-none font-semibold tracking-tight drop-shadow">{info ? (hasMaps && info.map ? prettyMap(info.map, s.game) : info.game || GAMES[s.game].name) : "—"}</div>
        {info && hasMaps && <div className="absolute right-4 bottom-2 font-mono text-[11px] text-muted-foreground">{info.map}</div>}
      </div>
      <CardHeader className="gap-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-base">
            <StatusDot status={s.status} />
            <Link to={`/servers/${s.id}`} className="truncate after:absolute after:inset-0">
              {s.name}
            </Link>
          </CardTitle>
          <GameBadge game={s.game} />
        </div>
        <CardDescription className="truncate font-mono text-xs">
          {s.host}:{s.port}
          {info?.name && info.name !== s.name && <span className="font-sans"> · {info.name}</span>}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {info ? (
          <>
            <div className="flex items-center justify-end text-sm">
              <PingText ping={s.status?.ping} />
            </div>
            <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} />
          </>
        ) : (
          <div className="flex h-[52px] items-center gap-2 text-sm text-muted-foreground">
            <WifiOff className="size-4" />
            {s.status ? (s.status.error ?? t("servers.offline")) : t("servers.waitingFirstQuery")}
          </div>
        )}
        {join && (
          <div className="relative z-10 flex justify-end">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="xs" asChild>
                  <a href={join}>
                    <Play /> {t("servers.join")}
                  </a>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("servers.joinTooltip")}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
