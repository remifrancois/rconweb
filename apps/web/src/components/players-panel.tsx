import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Bot, Loader2, MicOff, MoreHorizontal, RefreshCw, UserX, MessageSquareOff, Mic, MessageSquare } from "lucide-react";
import { countryFlag, type Player, type PlayerAction } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";

const ACTION_META: Record<PlayerAction, { label: string; icon: typeof Ban; danger?: boolean; duration?: boolean; reason?: boolean }> = {
  kick: { label: "Kick", icon: UserX, reason: true },
  ban: { label: "Ban (ID)", icon: Ban, danger: true, duration: true, reason: true },
  banip: { label: "Ban IP", icon: Ban, danger: true, duration: true, reason: true },
  mute: { label: "Mute voice", icon: MicOff, duration: true, reason: true },
  unmute: { label: "Unmute voice", icon: Mic },
  gag: { label: "Gag chat", icon: MessageSquareOff, duration: true, reason: true },
  ungag: { label: "Ungag chat", icon: MessageSquare },
};

export function PlayersPanel({ server }: { server: ServerView }) {
  const canOperate = useCan("operator");
  const players = useQuery({
    queryKey: ["players", server.id],
    queryFn: () => api.players(server.id),
    refetchInterval: 10_000,
  });
  const [pending, setPending] = useState<{ player: Player; action: PlayerAction } | null>(null);

  const list = players.data?.players ?? [];
  const humans = list.filter((p) => !p.bot);
  const bots = list.filter((p) => p.bot);

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>
            {humans.length} players · {bots.length} bots
          </span>
          {players.data && (
            <Badge variant="outline" className="text-[10px] uppercase">
              via {players.data.source}
            </Badge>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => void players.refetch()} disabled={players.isFetching}>
          <RefreshCw className={players.isFetching ? "animate-spin" : ""} /> Refresh
        </Button>
      </div>

      {players.data?.rconError && (
        <Alert>
          <AlertDescription>
            RCON status failed ({players.data.rconError}). Showing the public A2S list: no user ids, IPs or SteamIDs, so moderation is disabled.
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
              <TableHead>Name</TableHead>
              <TableHead>SteamID</TableHead>
              <TableHead>IP</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead className="text-right">Ping</TableHead>
              <TableHead className="text-right">Time</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {players.isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-4 animate-spin" />
                </TableCell>
              </TableRow>
            ) : list.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  Nobody on the server.
                </TableCell>
              </TableRow>
            ) : (
              list.map((p, i) => (
                <TableRow key={`${p.userId ?? "a"}-${p.name}-${i}`}>
                  <TableCell className="font-mono text-xs text-muted-foreground">{p.userId ?? "—"}</TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-1.5">
                      {p.bot && <Bot className="size-3.5 text-muted-foreground" />}
                      {p.steam?.avatar && <img src={p.steam.avatar} alt="" className="size-5 rounded" referrerPolicy="no-referrer" />}
                      {p.country && (
                        <span title={p.country} className="text-xs">
                          {p.country === "LAN" ? <Badge variant="outline" className="h-4 px-1 text-[9px]">LAN</Badge> : countryFlag(p.country) || p.country}
                        </span>
                      )}
                      {p.steam?.profileUrl ? (
                        <a href={p.steam.profileUrl} target="_blank" rel="noreferrer noopener" className="hover:underline">
                          {p.name}
                        </a>
                      ) : (
                        p.name || <span className="text-muted-foreground">(connecting)</span>
                      )}
                      {p.steam && (p.steam.vacBanned || p.steam.gameBans > 0) && (
                        <Badge variant="destructive" className="h-4 px-1 text-[9px]" title={`${p.steam.vacBans} VAC, ${p.steam.gameBans} game bans, last ${p.steam.daysSinceLastBan} days ago`}>
                          {p.steam.vacBanned ? "VAC" : "GAME BAN"}
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{p.steamId ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{p.ip ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.score ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.ping ?? "—"}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{p.time ?? "—"}</TableCell>
                  <TableCell>
                    {canOperate && p.userId !== null && server.playerActions.length > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel className="max-w-48 truncate">{p.name}</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {server.playerActions
                            .filter((a) => a !== "banip" || p.ip)
                            .map((a) => {
                              const m = ACTION_META[a];
                              return (
                                <DropdownMenuItem key={a} variant={m.danger ? "destructive" : "default"} onSelect={() => setPending({ player: p, action: a })}>
                                  <m.icon /> {m.label}
                                </DropdownMenuItem>
                              );
                            })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <PlayerActionDialog server={server} pending={pending} onClose={() => setPending(null)} onDone={() => void players.refetch()} />
    </div>
  );
}

function PlayerActionDialog({
  server,
  pending,
  onClose,
  onDone,
}: {
  server: ServerView;
  pending: { player: Player; action: PlayerAction } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(30);
  const run = useMutation({
    mutationFn: () => {
      const p = pending!.player;
      return api.playerAction(server.id, {
        action: pending!.action,
        userId: p.userId ?? undefined,
        name: p.name,
        ip: p.ip && p.ip !== "loopback" ? p.ip : undefined,
        steamId: p.steamId ?? undefined,
        reason: reason || undefined,
        minutes,
      });
    },
    onSuccess: (r) => {
      if (r.ok) toast.success(`${ACTION_META[pending!.action].label}: ${pending!.player.name}`);
      else toast.error(r.results.find((x) => !x.ok)?.error ?? "Failed");
      onDone();
      onClose();
      setReason("");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (!pending) return null;
  const meta = ACTION_META[pending.action];

  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {meta.label} {pending.player.name}
          </DialogTitle>
          <DialogDescription>
            User id #{pending.player.userId}
            {pending.player.steamId && ` · ${pending.player.steamId}`}
            {pending.player.ip && ` · ${pending.player.ip}`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {meta.duration && (
            <div className="grid gap-2">
              <Label htmlFor="minutes">Duration (minutes, 0 = permanent)</Label>
              <div className="flex gap-2">
                <Input id="minutes" type="number" min={0} max={525600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
                {[5, 30, 1440, 0].map((m) => (
                  <Button key={m} type="button" variant="outline" size="sm" className="h-8" onClick={() => setMinutes(m)}>
                    {m === 0 ? "Perm" : m >= 1440 ? `${m / 1440}d` : `${m}m`}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {meta.reason && (
            <div className="grid gap-2">
              <Label htmlFor="reason">Reason</Label>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Removed by admin" maxLength={100} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={meta.danger ? "destructive" : "default"} onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending && <Loader2 className="animate-spin" />}
            {meta.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
