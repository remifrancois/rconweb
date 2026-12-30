import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { GAMES, type Player, type PlayerAction } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { PlayerActionDialog } from "@/features/servers/tabs/players/player-action-dialog";
import { PlayerRow } from "@/features/servers/tabs/players/player-row";

export function PlayersPanel({ server }: { server: ServerView }) {
  const players = useQuery({
    queryKey: ["players", server.id],
    queryFn: () => api.players(server.id),
    refetchInterval: 10_000,
  });
  const [pending, setPending] = useState<{ player: Player; action: PlayerAction } | null>(null);
  const { t, tp } = useT();

  const list = players.data?.players ?? [];
  const steam = GAMES[server.game].join === "steam";
  // Other games have an id of their own (EA GUID, login…), when the server gives it.
  const showId = steam || list.some((p) => p.steamId);
  const cols = showId ? 8 : 7;
  const humans = list.filter((p) => !p.bot);
  const bots = list.filter((p) => p.bot);

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>
            {tp("players.count", humans.length)} · {tp("common.bots", bots.length)}
          </span>
          {players.data && (
            <Badge variant="outline" className="text-[10px] uppercase">
              {t("players.via", { source: players.data.source })}
            </Badge>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => void players.refetch()} disabled={players.isFetching}>
          <RefreshCw className={players.isFetching ? "animate-spin" : ""} /> {t("common.refresh")}
        </Button>
      </div>

      {players.data?.rconError && (
        <Alert>
          <AlertDescription>
            {t("players.rconFailed", { error: players.data.rconError })}
          </AlertDescription>
        </Alert>
      )}
      {players.error && (
        <Alert variant="destructive">
          <AlertDescription>{(players.error as Error).message}</AlertDescription>
        </Alert>
      )}

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">#</TableHead>
              <TableHead>{t("players.name")}</TableHead>
              {showId && <TableHead>{steam ? "SteamID" : "ID"}</TableHead>}
              <TableHead>IP</TableHead>
              <TableHead className="text-right">{t("players.score")}</TableHead>
              <TableHead className="text-right">{t("servers.ping")}</TableHead>
              <TableHead className="text-right">{t("players.time")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {players.isLoading ? (
              <TableRow>
                <TableCell colSpan={cols} className="py-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-4 animate-spin" />
                </TableCell>
              </TableRow>
            ) : list.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="py-8 text-center text-muted-foreground">
                  {t("players.empty")}
                </TableCell>
              </TableRow>
            ) : (
              list.map((p, i) => (
                <PlayerRow showId={showId} key={`${p.userId ?? "a"}-${p.name}-${i}`} p={p} server={server} onAction={(action) => setPending({ player: p, action })} />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <PlayerActionDialog server={server} pending={pending} onClose={() => setPending(null)} onDone={() => void players.refetch()} />
    </div>
  );
}
