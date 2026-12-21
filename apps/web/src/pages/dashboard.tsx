import { Link } from "react-router";
import { Plus, Server, Users, Wifi, WifiOff, Bot, Play } from "lucide-react";
import { steamJoinUrl } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ServerFormDialog } from "@/components/server-form-dialog";
import { GameBadge, PingText, PlayerBar, StatusDot } from "@/components/server-bits";
import { useCan, useServers } from "@/lib/hooks";
import type { ServerView } from "@/lib/api";

export function DashboardPage() {
  const { data: servers, isLoading } = useServers();
  const isAdmin = useCan("admin");

  const online = servers?.filter((s) => s.status?.online) ?? [];
  const players = online.reduce((n, s) => n + (s.status?.info?.players ?? 0) - (s.status?.info?.bots ?? 0), 0);
  const bots = online.reduce((n, s) => n + (s.status?.info?.bots ?? 0), 0);

  return (
    <div className="mx-auto grid max-w-7xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Live status of your Counter-Strike servers.</p>
        </div>
        {isAdmin && (
          <ServerFormDialog
            trigger={
              <Button>
                <Plus /> Add server
              </Button>
            }
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={Server} label="Servers" value={servers?.length ?? 0} />
        <Stat icon={Wifi} label="Online" value={online.length} />
        <Stat icon={Users} label="Players" value={players} />
        <Stat icon={Bot} label="Bots" value={bots} />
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
              <p className="font-medium">No servers yet</p>
              <p className="text-sm text-muted-foreground">Add a CS 1.6, CSS or CS2 server with its RCON password.</p>
            </div>
            {isAdmin && (
              <ServerFormDialog
                trigger={
                  <Button>
                    <Plus /> Add your first server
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
  return (
    <Card className="group relative gap-3 transition-colors hover:border-primary/50">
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
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">{info.map}</span>
              <PingText ping={s.status?.ping} />
            </div>
            <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} />
          </>
        ) : (
          <div className="flex h-[52px] items-center gap-2 text-sm text-muted-foreground">
            <WifiOff className="size-4" />
            {s.status ? (s.status.error ?? "Offline") : "Waiting for first query…"}
          </div>
        )}
        <div className="relative z-10 flex justify-end">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="xs" asChild>
                <a href={steamJoinUrl(s.host, s.port)}>
                  <Play /> Join
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Open the game and connect</TooltipContent>
          </Tooltip>
        </div>
      </CardContent>
    </Card>
  );
}
