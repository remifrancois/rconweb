import type { LiveState, MatchState } from "@rcon/shared";
import { Crosshair, Swords } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { teamColor } from "@/components/shared/team";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function NowPlayingCard({ live, m, onOpenTab }: { live: LiveState | undefined; m: MatchState | null; onOpenTab: (tab: string) => void }) {
  const { t } = useT();
  return (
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
              <span className="text-sky-600 dark:text-sky-400">{live?.scoreCT ?? 0}</span> : <span className="text-amber-600 dark:text-amber-400">{live?.scoreT ?? 0}</span>
            </div>
            <span className="text-xs text-muted-foreground">CT : T</span>
          </div>
        )}
        <div className="grid gap-1 border-t pt-2 text-xs">
          {(live?.kills ?? []).slice(-5).reverse().map((k, i) => (
            <div key={`${k.ts}-${i}`} className="flex items-center gap-1.5">
              <span className={cn("truncate", teamColor(k.killerTeam))}>{k.killer}</span>
              <span className="rounded bg-muted px-1 font-mono text-[10px]">{k.weapon}</span>
              {k.headshot && <Crosshair className="size-3 text-red-600 dark:text-red-400" />}
              <span className={cn("truncate", teamColor(k.victimTeam))}>{k.victim}</span>
            </div>
          ))}
          {!live?.kills.length && <span className="text-muted-foreground">{t("overview.noKills")}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

