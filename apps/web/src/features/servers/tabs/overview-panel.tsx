import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Activity, Bot, Clock, Crosshair, Gamepad2, Map as MapIcon, Radio, Shield, Signal, Swords, Trophy, Users } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { PingText, PlayerBar } from "@/components/shared/server-bits";
import { useLive, useMatch } from "@/features/servers/tabs/match-panel";
import { RankSummaryCards, RankTable } from "@/features/rank/rank-table";
import { teamColor } from "@/components/shared/team";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT, type TFn } from "@/lib/i18n";

const ago = (t: TFn, formatDateTime: (d: string) => string, iso: string | null | undefined) => {
  if (!iso) return t("overview.never");
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? t("overview.secondsAgo", { n: s }) : s < 3600 ? t("overview.minutesAgo", { n: Math.round(s / 60) }) : formatDateTime(iso);
};

/** One-screen answer to "is the server up, who's on it, what's playing". */
export function OverviewPanel({ server, onOpenTab }: { server: ServerView; onOpenTab: (tab: string) => void }) {
  const status = server.status;
  const info = status?.info;
  const live = useLive(server.id);
  const match = useMatch(server.id);
  const humans = info ? info.players - info.bots : 0;
  const m = match.data && match.data.phase !== "ended" ? match.data : null;
  const { t, tp, formatDateTime } = useT();

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          icon={Activity}
          label={t("overview.server")}
          value={status ? (status.online ? t("overview.running") : t("overview.down")) : t("overview.checking")}
          tone={status?.online ? "good" : status ? "bad" : undefined}
          sub={status?.online ? t("overview.checked", { ago: ago(t, formatDateTime, status.updatedAt) }) : (status?.error ?? "")}
        />
        <Tile icon={Users} label={t("dashboard.players")} value={info ? `${humans} / ${info.maxPlayers}` : "—"} sub={info ? tp("common.bots", info.bots) : ""} />
        <Tile icon={MapIcon} label={t("overview.currentMap")} value={info?.map ?? live.data?.map ?? "—"} sub={live.data?.round ? t("overview.round", { n: live.data.round }) : ""} />
        <Tile icon={Signal} label={t("overview.pingFromPanel")} value={<PingText ping={status?.ping} />} sub={info?.version ? `v${info.version}` : ""} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Gamepad2 className="size-4" /> {t("overview.details")}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row k={t("overview.nameA2s")} v={info?.name ?? "—"} />
            <Row k={t("servers.game")} v={GAMES[server.game].name} />
            <Row k={t("overview.address")} v={<span className="font-mono">{`${server.host}:${server.port}`}</span>} />
            <Row k={t("overview.slots")} v={info ? <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} /> : "—"} />
            <Row
              k={t("overview.security")}
              v={
                info ? (
                  <span className="flex gap-1">
                    <Badge variant={info.vac ? "default" : "outline"}>
                      <Shield /> {info.vac ? "VAC" : t("overview.noVac")}
                    </Badge>
                    <Badge variant="outline">{info.visibility === "private" ? t("overview.passwordProtected") : t("overview.public")}</Badge>
                  </span>
                ) : (
                  "—"
                )
              }
            />
            <Row k={t("overview.type")} v={info ? `${info.serverType === "d" ? t("overview.dedicated") : info.serverType === "l" ? t("overview.listen") : info.serverType} · ${info.environment === "l" ? "Linux" : info.environment === "w" ? "Windows" : info.environment}` : "—"} />
            {info?.keywords && <Row k={t("overview.tags")} v={<span className="font-mono text-xs">{info.keywords}</span>} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Swords className="size-4" /> {t("overview.nowPlaying")}
            </CardTitle>
            <CardDescription>
              <button type="button" className="hover:underline" onClick={() => onOpenTab("match")}>
                {t("overview.openMatchTab")}
              </button>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {m ? (
              <div className="grid gap-1 text-center">
                <Badge className="mx-auto">{t(`matchPhase.${m.phase}`)}</Badge>
                <div className="font-mono text-3xl font-bold">
                  <span className={teamColor(m.team1Side)}>{m.score1}</span> : <span className={teamColor(m.team1Side === "CT" ? "TERRORIST" : "CT")}>{m.score2}</span>
                </div>
                <div className="text-sm">
                  {m.settings.team1} {t("common.vs")} {m.settings.team2}
                </div>
                {(m.phase === "warmup" || m.phase === "halftime") && (
                  <div className="text-xs text-muted-foreground">
                    {t("overview.ready", { n: m.ready.length, total: m.settings.readyNeeded })}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-1 text-center">
                <span className="text-xs text-muted-foreground">{t("overview.noPanelMatch")}</span>
                <div className="font-mono text-3xl font-bold">
                  <span className="text-sky-600 dark:text-sky-400">{live.data?.scoreCT ?? 0}</span> : <span className="text-amber-600 dark:text-amber-400">{live.data?.scoreT ?? 0}</span>
                </div>
                <span className="text-xs text-muted-foreground">CT : T</span>
              </div>
            )}
            <div className="grid gap-1 border-t pt-2 text-xs">
              {(live.data?.kills ?? []).slice(-5).reverse().map((k, i) => (
                <div key={`${k.ts}-${i}`} className="flex items-center gap-1.5">
                  <span className={cn("truncate", teamColor(k.killerTeam))}>{k.killer}</span>
                  <span className="rounded bg-muted px-1 font-mono text-[10px]">{k.weapon}</span>
                  {k.headshot && <Crosshair className="size-3 text-red-600 dark:text-red-400" />}
                  <span className={cn("truncate", teamColor(k.victimTeam))}>{k.victim}</span>
                </div>
              ))}
              {!live.data?.kills.length && <span className="text-muted-foreground">{t("overview.noKills")}</span>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Radio className="size-4" /> {t("overview.liveData")}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row k={t("overview.liveLogs")} v={live.data?.logsEnabled ? <Badge>{t("common.on")}</Badge> : <Badge variant="outline">{t("common.off")}</Badge>} />
            <Row
              k={t("overview.lastLogLine")}
              v={
                <span className="flex items-center gap-1">
                  <Clock className="size-3" /> {ago(t, formatDateTime, live.data?.lastLogAt)}
                </span>
              }
            />
            <Row k={t("overview.playersSeen")} v={Object.keys(live.data?.players ?? {}).length} />
            <Row
              k={t("dashboard.bots")}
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
              <Trophy className="size-4" /> {t("overview.topPlayers")}
            </span>
            <button type="button" className="text-xs font-normal text-muted-foreground hover:underline" onClick={() => onOpenTab("rank")}>
              {t("overview.fullRanking")}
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
  const { t } = useT();
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("overview.rankIntro")} <span className="font-mono">!rank</span>, <span className="font-mono">/rank</span>, <span className="font-mono">!top</span> {t("common.or")}{" "}
          <span className="font-mono">!stats</span> {t("overview.rankIntroEnd")}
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
  const { t } = useT();
  const q = useQuery({ queryKey: ["rank-chat", serverId], queryFn: () => api.rankChat(serverId) });
  const set = useMutation({
    mutationFn: (v: boolean) => api.setRankChat(serverId, v),
    onSuccess: (r) => {
      qc.setQueryData(["rank-chat", serverId], r);
      toast.success(r.enabled ? t("overview.rankChatOn") : t("overview.rankChatOff"));
    },
  });
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{t("overview.rankChatToggle")}</span>
      <Switch checked={!!q.data?.enabled} disabled={!canOperate || set.isPending} onCheckedChange={(v) => set.mutate(v)} />
    </label>
  );
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Users; label: string; value: ReactNode; sub?: string; tone?: "good" | "bad" }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-start gap-3 px-4">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tone === "good" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : tone === "bad" ? "bg-red-500/15 text-red-600 dark:text-red-400" : "bg-muted text-muted-foreground")}>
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
