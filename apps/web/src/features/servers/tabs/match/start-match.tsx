import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Play, Swords } from "lucide-react";
import { BUILTIN_PRESETS, GAMES, type MatchState } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SideBadge } from "@/components/shared/team";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { presetDescription, presetName } from "@/lib/i18n-data";
import { QuickModes } from "@/features/servers/tabs/match/quick-modes";

export function StartMatch({ server, last }: { server: ServerView; last: MatchState | null }) {
  const canOperate = useCan("matches.run");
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

      <QuickModes server={server} matchPresets={matchPresets} otherPresets={otherPresets} saved={saved} />
    </div>
  );
}
