import { useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Play, RefreshCw, Trash2, KeyRound, ShieldAlert } from "lucide-react";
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
import { api } from "@/lib/api";
import { useCan, useServer } from "@/lib/hooks";

export function ServerPage() {
  const id = Number(useParams().id);
  const { data: server, isLoading, error } = useServer(id);
  const isAdmin = useCan("admin");
  const qc = useQueryClient();
  const navigate = useNavigate();

  const refresh = useMutation({
    mutationFn: () => api.refresh(id),
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteServer(id),
    onSuccess: () => {
      toast.success("Server removed");
      void qc.invalidateQueries({ queryKey: ["servers"] });
      navigate("/");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (isLoading) return <Skeleton className="mx-auto h-40 max-w-7xl rounded-xl" />;
  if (error || !server) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-xl">
        <AlertDescription>{(error as Error | null)?.message ?? "Server not found"}</AlertDescription>
      </Alert>
    );
  }

  const info = server.status?.info;
  const game = GAMES[server.game];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5">
          <div className="min-w-0 flex-1">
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
              <span>{PLUGIN_LABELS[server.adminPlugin]}</span>
              {info?.version && <span className="font-mono text-xs">v{info.version}</span>}
            </div>
          </div>
          {info ? (
            <div className="flex items-center gap-8">
              <div>
                <div className="text-xs text-muted-foreground">Map</div>
                <div className="font-medium">{info.map}</div>
              </div>
              <div className="w-32">
                <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} />
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Ping</div>
                <PingText ping={server.status?.ping} />
              </div>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">{server.status?.error ?? "Offline"}</span>
          )}
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
              {refresh.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Refresh
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={steamJoinUrl(server.host, server.port)}>
                <Play /> Join
              </a>
            </Button>
            {isAdmin && (
              <>
                <ServerFormDialog
                  server={server}
                  trigger={
                    <Button variant="outline" size="icon-sm" aria-label="Edit server">
                      <Pencil />
                    </Button>
                  }
                />
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="icon-sm" aria-label="Delete server">
                      <Trash2 />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {server.name}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This removes the server and its stored RCON password from the panel. The game server itself is not touched.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
                        Remove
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
          <AlertDescription>No RCON password stored. Status and the public player list work; commands need the password (edit the server).</AlertDescription>
        </Alert>
      )}
      {server.game === "cs16" && (
        <Alert>
          <ShieldAlert />
          <AlertDescription>
            CS 1.6 RCON travels over UDP in clear text. Keep it on your LAN or a VPN. Bots need ZBot or POD-Bot installed.
          </AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="console">
        <TabsList>
          <TabsTrigger value="console">Console</TabsTrigger>
          <TabsTrigger value="players">Players</TabsTrigger>
          <TabsTrigger value="actions">Quick actions</TabsTrigger>
          <TabsTrigger value="maps">Maps</TabsTrigger>
        </TabsList>
        <TabsContent value="console" className="mt-3">
          <ConsolePanel serverId={server.id} game={server.game} />
        </TabsContent>
        <TabsContent value="players" className="mt-3">
          <PlayersPanel server={server} />
        </TabsContent>
        <TabsContent value="actions" className="mt-3">
          <ActionsPanel serverId={server.id} game={server.game} />
        </TabsContent>
        <TabsContent value="maps" className="mt-3">
          <MapsPanel serverId={server.id} game={server.game} currentMap={info?.map} />
        </TabsContent>
      </Tabs>
      <p className="text-center text-xs text-muted-foreground">{game.name} · RCON {game.rconProtocol === "goldsrc-udp" ? "GoldSrc UDP" : "Source TCP"}</p>
    </div>
  );
}
