import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Activity, Bot, Clock, Crosshair, Gamepad2, Map as MapIcon, Radio, Shield, Signal, Swords, Trophy, Users } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { PingText, PlayerBar } from "@/components/server-bits";
import { useLive, useMatch } from "@/components/match-panel";
import { RankSummaryCards, RankTable } from "@/components/rank-table";
import { teamColor } from "@/components/team";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";

const ago = (iso: string | null | undefined) => {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(iso).toLocaleString();
};

/** One-screen answer to "is the server up, who's on it, what's playing". */
export function OverviewPanel({ server, onOpenTab }: { server: ServerView; onOpenTab: (tab: string) => void }) {
  const status = server.status;
  const info = status?.info;
  const live = useLive(server.id);
  const match = useMatch(server.id);
  const humans = info ? info.players - info.bots : 0;
  const m = match.data && match.data.phase !== "ended" ? match.data : null;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          icon={Activity}
          label="Server"
          value={status ? (status.online ? "Running" : "Down") : "Checking…"}
          tone={status?.online ? "good" : status ? "bad" : undefined}
          sub={status?.online ? `checked ${ago(status.updatedAt)}` : (status?.error ?? "")}
        />
        <Tile icon={Users} label="Players" value={info ? `${humans} / ${info.maxPlayers}` : "—"} sub={info ? `${info.bots} bots` : ""} />
        <Tile icon={MapIcon} label="Current map" value={info?.map ?? live.data?.map ?? "—"} sub={live.data?.round ? `round ${live.data.round}` : ""} />
        <Tile icon={Signal} label="Ping from panel" value={<PingText ping={status?.ping} />} sub={info?.version ? `v${info.version}` : ""} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Gamepad2 className="size-4" /> Server details
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row k="Name (A2S)" v={info?.name ?? "—"} />
            <Row k="Game" v={GAMES[server.game].name} />
            <Row k="Address" v={<span className="font-mono">{`${server.host}:${server.port}`}</span>} />
            <Row k="Slots" v={info ? <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} /> : "—"} />
            <Row
              k="Security"
              v={
                info ? (
                  <span className="flex gap-1">
                    <Badge variant={info.vac ? "default" : "outline"}>
                      <Shield /> {info.vac ? "VAC" : "No VAC"}
                    </Badge>
                    <Badge variant="outline">{info.visibility === "private" ? "Password" : "Public"}</Badge>
                  </span>
                ) : (
                  "—"
                )
              }
            />
            <Row k="Type" v={info ? `${info.serverType === "d" ? "Dedicated" : info.serverType === "l" ? "Listen" : info.serverType} · ${info.environment === "l" ? "Linux" : info.environment === "w" ? "Windows" : info.environment}` : "—"} />
            {info?.keywords && <Row k="Tags" v={<span className="font-mono text-xs">{info.keywords}</span>} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Swords className="size-4" /> Now playing
            </CardTitle>
            <CardDescription>
              <button type="button" className="hover:underline" onClick={() => onOpenTab("match")}>
                Open the Match tab
              </button>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {m ? (
              <div className="grid gap-1 text-center">
                <Badge className="mx-auto">{m.phase}</Badge>
                <div className="font-mono text-3xl font-bold">
                  <span className={teamColor(m.team1Side)}>{m.score1}</span> : <span className={teamColor(m.team1Side === "CT" ? "TERRORIST" : "CT")}>{m.score2}</span>
                </div>
                <div className="text-sm">
                  {m.settings.team1} vs {m.settings.team2}
                </div>
                {(m.phase === "warmup" || m.phase === "halftime") && (
                  <div className="text-xs text-muted-foreground">
                    {m.ready.length}/{m.settings.readyNeeded} ready
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-1 text-center">
                <span className="text-xs text-muted-foreground">No panel match. Server score:</span>
                <div className="font-mono text-3xl font-bold">
                  <span className="text-sky-400">{live.data?.scoreCT ?? 0}</span> : <span className="text-amber-400">{live.data?.scoreT ?? 0}</span>
                </div>
                <span className="text-xs text-muted-foreground">CT : T</span>
              </div>
            )}
            <div className="grid gap-1 border-t pt-2 text-xs">
              {(live.data?.kills ?? []).slice(-5).reverse().map((k, i) => (
                <div key={`${k.ts}-${i}`} className="flex items-center gap-1.5">
                  <span className={cn("truncate", teamColor(k.killerTeam))}>{k.killer}</span>
                  <span className="rounded bg-muted px-1 font-mono text-[10px]">{k.weapon}</span>
                  {k.headshot && <Crosshair className="size-3 text-red-400" />}
                  <span className={cn("truncate", teamColor(k.victimTeam))}>{k.victim}</span>
                </div>
              ))}
              {!live.data?.kills.length && <span className="text-muted-foreground">No recent kills.</span>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Radio className="size-4" /> Live data
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row k="Live logs" v={live.data?.logsEnabled ? <Badge>On</Badge> : <Badge variant="outline">Off</Badge>} />
            <Row
              k="Last log line"
              v={
                <span className="flex items-center gap-1">
                  <Clock className="size-3" /> {ago(live.data?.lastLogAt)}
                </span>
              }
            />
            <Row k="Players seen in logs" v={Object.keys(live.data?.players ?? {}).length} />
            <Row
              k="Bots"
              v={
                <span className="flex items-center gap-1">
                  <Bot className="size-3" /> {info?.bots ?? 0}
                </span>
              }
            />
            <RankChatToggle serverId={server.id} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <Trophy className="size-4" /> Top players on this server
            </span>
            <button type="button" className="text-xs font-normal text-muted-foreground hover:underline" onClick={() => onOpenTab("rank")}>
              Full ranking
            </button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <RankTable serverId={server.id} compact />
        </CardContent>
      </Card>
    </div>
  );
}

export function RankPanel({ server }: { server: ServerView }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Built from this server's live logs. Players can type <span className="font-mono">!rank</span>, <span className="font-mono">/rank</span>,{" "}
          <span className="font-mono">!top</span> or <span className="font-mono">!stats</span> in chat.
        </p>
        <div className="rounded-lg border px-3 py-1.5">
          <RankChatToggle serverId={server.id} />
        </div>
      </div>
      <RankSummaryCards serverId={server.id} />
      <RankTable serverId={server.id} />
    </div>
  );
}

function RankChatToggle({ serverId }: { serverId: number }) {
  const canOperate = useCan("operator");
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rank-chat", serverId], queryFn: () => api.rankChat(serverId) });
  const set = useMutation({
    mutationFn: (v: boolean) => api.setRankChat(serverId, v),
    onSuccess: (r) => {
      qc.setQueryData(["rank-chat", serverId], r);
      toast.success(r.enabled ? "!rank answers on" : "!rank answers off");
    },
  });
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">Answer !rank in chat</span>
      <Switch checked={!!q.data?.enabled} disabled={!canOperate || set.isPending} onCheckedChange={(v) => set.mutate(v)} />
    </label>
  );
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Users; label: string; value: ReactNode; sub?: string; tone?: "good" | "bad" }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-start gap-3 px-4">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tone === "good" ? "bg-emerald-500/15 text-emerald-400" : tone === "bad" ? "bg-red-500/15 text-red-400" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="truncate text-lg font-semibold">{value}</div>
          {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
        </div>
      </CardContent>
    </Card>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] items-center gap-2">
      <span className="text-muted-foreground">{k}</span>
      <span className="min-w-0 truncate">{v}</span>
    </div>
  );
}
