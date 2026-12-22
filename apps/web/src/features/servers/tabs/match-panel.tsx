import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Crosshair, Flag, Loader2, Pause, Play, Radio, Repeat, Skull, Square, Swords, Zap } from "lucide-react";
import { BUILTIN_PRESETS, GAMES, type LiveState, type MatchState, type Team } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SideBadge, teamColor } from "@/components/shared/team";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT, type TKey } from "@/lib/i18n";
import { presetDescription, presetName } from "@/lib/i18n-data";

export function useLive(serverId: number) {
  return useQuery({ queryKey: ["live", serverId], queryFn: () => api.live(serverId) });
}

export function useMatch(serverId: number) {
  return useQuery({ queryKey: ["match", serverId], queryFn: () => api.match(serverId) });
}

export function MatchPanel({ server }: { server: ServerView }) {
  const match = useMatch(server.id);
  const live = useLive(server.id);
  const m = match.data;
  const { t } = useT();

  return (
    <div className="grid gap-4">
      {live.data && !live.data.logsEnabled && (
        <Alert>
          <Radio />
          <AlertDescription>
            {t("match.logsOff")}
          </AlertDescription>
        </Alert>
      )}
      {m && m.phase !== "ended" ? <MatchBoard server={server} match={m} /> : <StartMatch server={server} last={m ?? null} />}
      {live.data && <LiveBoard live={live.data} />}
    </div>
  );
}

function StartMatch({ server, last }: { server: ServerView; last: MatchState | null }) {
  const canOperate = useCan("operator");
  const presets = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const matchPresets = BUILTIN_PRESETS.filter((p) => p.kind === "match" && p.lines[server.game]);
  const otherPresets = BUILTIN_PRESETS.filter((p) => p.kind !== "match" && p.lines[server.game]);
  const saved = (presets.data?.saved ?? []).filter((p) => p.game === server.game);

  const [presetId, setPresetId] = useState(matchPresets[0]?.id ?? "");
  const builtin = BUILTIN_PRESETS.find((p) => p.id === presetId);
  const [map, setMap] = useState("__keep");
  const [team1, setTeam1] = useState("Team A");
  const [team2, setTeam2] = useState("Team B");
  const [ready, setReady] = useState(builtin?.players ?? 10);
  const [knife, setKnife] = useState(server.game === "cs2");
  const [password, setPassword] = useState("");
  const { t, tx } = useT();

  useEffect(() => {
    if (builtin?.players) setReady(builtin.players);
  }, [builtin?.players]);

  const maps = useMemo(() => [...new Set([...(builtin?.maps?.[server.game] ?? []), ...GAMES[server.game].maps])], [builtin, server.game]);

  const start = useMutation({
    mutationFn: () =>
      api.startMatch(server.id, {
        presetId,
        map: map === "__keep" ? null : map,
        team1,
        team2,
        readyNeeded: ready,
        knife: server.game === "cs2" && knife,
        password: password || undefined,
      }),
    onSuccess: () => toast.success(t("match.created")),
    onError: (e) => toast.error((e as Error).message),
  });

  const apply = useMutation({
    mutationFn: (id: string) => api.applyPreset(server.id, id),
    onSuccess: (r) => (r.ok ? toast.success(t("match.presetApplied")) : toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"))),
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Swords className="size-4" /> {t("match.startTitle")}
          </CardTitle>
          <CardDescription>
            {t("match.startDescription")} <span className="font-mono">!ready</span>.
            {last && (
              <span className="mt-1 block">
                {t("match.lastMatch")} {last.settings.team1} {last.score1} – {last.score2} {last.settings.team2}
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>{t("match.format")}</Label>
              <Select value={presetId} onValueChange={setPresetId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("match.pickFormat")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>{t("match.builtIn")}</SelectLabel>
                    {matchPresets.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {presetName(tx, p)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  {saved.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t("match.myPresets")}</SelectLabel>
                      {saved.map((p) => (
                        <SelectItem key={p.id} value={`db:${p.id}`}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                </SelectContent>
              </Select>
              {builtin && <p className="text-xs text-muted-foreground">{presetDescription(tx, builtin)}</p>}
            </div>
            <div className="grid gap-2">
              <Label>{t("servers.map")}</Label>
              <Select value={map} onValueChange={setMap}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__keep">{t("match.keepMap")}</SelectItem>
                  {maps.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="team1">
                {t("match.team1")} <SideBadge side="CT" className="ml-1" />
              </Label>
              <Input id="team1" value={team1} maxLength={32} onChange={(e) => setTeam1(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="team2">
                {t("match.team2")} <SideBadge side="TERRORIST" className="ml-1" />
              </Label>
              <Input id="team2" value={team2} maxLength={32} onChange={(e) => setTeam2(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor="ready">{t("match.playersToReady")}</Label>
              <Input id="ready" type="number" min={1} max={64} value={ready} onChange={(e) => setReady(Number(e.target.value))} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mpw">{t("match.serverPassword")}</Label>
              <Input id="mpw" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("match.unchanged")} />
            </div>
            <div className="grid gap-2">
              <Label>{t("matchPhase.knife")}</Label>
              <div className="flex h-8 items-center gap-2">
                <Switch checked={server.game === "cs2" && knife} onCheckedChange={setKnife} disabled={server.game !== "cs2"} />
                <span className="text-xs text-muted-foreground">{server.game === "cs2" ? t("match.knifeWinnerPicks") : t("match.knifeCs2Only")}</span>
              </div>
            </div>
          </div>
          <Button onClick={() => start.mutate()} disabled={!canOperate || !presetId || start.isPending} className="justify-self-start">
            {start.isPending ? <Loader2 className="animate-spin" /> : <Play />}
            {t("match.create")}
          </Button>
          {map !== "__keep" && <p className="text-xs text-muted-foreground">{t("match.mapFirst")}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="size-4" /> {t("match.quickModes")}
          </CardTitle>
          <CardDescription>{t("match.quickModesDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {[...matchPresets, ...otherPresets].map((p) => (
            <Button key={p.id} variant="outline" className="h-auto justify-start py-2 text-left" disabled={!canOperate || apply.isPending} onClick={() => apply.mutate(p.id)}>
              <div className="grid">
                <span>{presetName(tx, p)}</span>
                <span className="text-xs font-normal whitespace-normal text-muted-foreground">{presetDescription(tx, p)}</span>
              </div>
            </Button>
          ))}
          {saved.map((p) => (
            <Button key={p.id} variant="outline" className="justify-start" disabled={!canOperate || apply.isPending} onClick={() => apply.mutate(`db:${p.id}`)}>
              {p.name}
            </Button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function MatchBoard({ server, match: m }: { server: ServerView; match: MatchState }) {
  const canOperate = useCan("operator");
  const { t } = useT();
  const control = useMutation({
    mutationFn: (a: Parameters<typeof api.matchControl>[1]) => api.matchControl(server.id, a),
    onError: (e) => toast.error((e as Error).message),
  });
  const side2 = m.team1Side === "CT" ? "TERRORIST" : "CT";
  const waiting = m.phase === "warmup" || m.phase === "halftime";
  const btn = (action: Parameters<typeof api.matchControl>[1], label: TKey, Icon: typeof Play, variant: "outline" | "destructive" | "default" = "outline") => (
    <Button size="sm" variant={variant} disabled={!canOperate || control.isPending} onClick={() => control.mutate(action)}>
      <Icon /> {t(label)}
    </Button>
  );

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-r from-sky-500/10 via-transparent to-amber-500/10">
        <CardContent className="grid gap-5 py-6">
          <div className="flex items-center justify-center gap-2">
            <Badge variant={m.phase === "live" ? "default" : "secondary"} className={cn(m.phase === "live" && "animate-pulse")}>
              {t(`matchPhase.${m.phase}`)}
            </Badge>
            {m.half === 2 && <Badge variant="outline">{t("match.secondHalf")}</Badge>}
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-6">
            <div className="text-right">
              <div className="text-xl font-semibold">{m.settings.team1}</div>
              <SideBadge side={m.team1Side} />
            </div>
            <div className="font-mono text-5xl font-bold tabular-nums">
              <span className={teamColor(m.team1Side)}>{m.score1}</span>
              <span className="mx-3 text-muted-foreground">:</span>
              <span className={teamColor(side2)}>{m.score2}</span>
            </div>
            <div>
              <div className="text-xl font-semibold">{m.settings.team2}</div>
              <SideBadge side={side2} />
            </div>
          </div>
          {waiting && (
            <div className="mx-auto grid w-full max-w-md gap-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{t("match.ready")}</span>
                <span className="font-mono">
                  {m.ready.length}/{m.settings.readyNeeded}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, (m.ready.length / m.settings.readyNeeded) * 100)}%` }} />
              </div>
            </div>
          )}
          {m.phase === "knife-choice" && m.knifeWinner && (
            <p className="text-center text-sm">
              <span className="font-medium">{m.knifeWinner === m.team1Side ? m.settings.team1 : m.settings.team2}</span> {t("match.wonKnife")}{" "}
              <span className="font-mono">!stay</span> {t("common.or")} <span className="font-mono">!switch</span>.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {waiting && btn("force-start", "match.forceStart", Play, "default")}
            {(m.phase === "knife" || m.phase === "knife-choice") && btn("go-live", "match.skipToLive", Play, "default")}
            {(m.phase === "live" || m.phase === "knife") && btn("pause", "match.pause", Pause)}
            {m.phase === "paused" && btn("unpause", "match.unpause", Play, "default")}
            {btn("swap", "match.fixSides", Repeat)}
            {btn("end", "match.end", Square, "destructive")}
          </div>
          <p className="text-center text-xs text-muted-foreground">
            {t("match.chatCommands")} !ready !unready !pause !tech !unpause {server.game === "cs2" && "!stay !switch"} · {t("match.preset")} {m.settings.presetId}
          </p>
        </CardContent>
      </div>
    </Card>
  );
}

function LiveBoard({ live }: { live: LiveState }) {
  const players = Object.values(live.players);
  const { t: tr } = useT();
  const side = (t: Team) => players.filter((p) => p.team === t).sort((a, b) => b.kills - a.kills);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr_20rem]">
      {(["CT", "TERRORIST"] as const).map((t) => (
        <Card key={t} className="gap-2 py-4">
          <CardHeader className="px-4">
            <CardTitle className={cn("flex items-center justify-between text-sm", teamColor(t))}>
              <span>{t === "CT" ? tr("match.counterTerrorists") : tr("match.terrorists")}</span>
              <span className="font-mono text-lg">{t === "CT" ? live.scoreCT : live.scoreT}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <div className="grid grid-cols-[1fr_2.5rem_2.5rem_2.5rem] gap-y-1 text-sm">
              <span className="text-xs text-muted-foreground">{tr("match.player")}</span>
              <span className="text-right text-xs text-muted-foreground">K</span>
              <span className="text-right text-xs text-muted-foreground">D</span>
              <span className="text-right text-xs text-muted-foreground">HS</span>
              {side(t).map((p) => (
                <div key={p.name} className="contents">
                  <span className="truncate">{p.name}</span>
                  <span className="text-right font-mono tabular-nums">{p.kills}</span>
                  <span className="text-right font-mono tabular-nums text-muted-foreground">{p.deaths}</span>
                  <span className="text-right font-mono tabular-nums text-muted-foreground">{p.headshots}</span>
                </div>
              ))}
              {side(t).length === 0 && <span className="col-span-4 text-xs text-muted-foreground">{tr("match.noPlayerSeen")}</span>}
            </div>
          </CardContent>
        </Card>
      ))}
      <Card className="gap-2 py-4">
        <CardHeader className="px-4">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Skull className="size-4" /> {tr("match.killFeed")}
            {live.map && <span className="ml-auto flex items-center gap-1 text-xs font-normal text-muted-foreground"><Flag className="size-3" />{live.map}</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid max-h-72 gap-1 overflow-y-auto px-4 text-xs">
          {[...live.kills].reverse().map((k, i) => (
            <div key={`${k.ts}-${i}`} className="flex items-center gap-1.5">
              <span className={cn("truncate font-medium", teamColor(k.killerTeam))}>{k.killer}</span>
              <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px]">{k.weapon}</span>
              {k.headshot && <Crosshair className="size-3 shrink-0 text-red-600 dark:text-red-400" />}
              <span className={cn("truncate", teamColor(k.victimTeam))}>{k.victim}</span>
            </div>
          ))}
          {live.kills.length === 0 && <span className="text-muted-foreground">{tr("match.killsAppear")}</span>}
        </CardContent>
      </Card>
    </div>
  );
}
