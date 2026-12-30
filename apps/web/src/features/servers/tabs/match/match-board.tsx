import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pause, Play, Repeat, Square } from "lucide-react";
import { type MatchState } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SideBadge, teamColor } from "@/components/shared/team";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT, type TKey } from "@/lib/i18n";

export function MatchBoard({ server, match: m }: { server: ServerView; match: MatchState }) {
  const canOperate = useCan("matches.run");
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
