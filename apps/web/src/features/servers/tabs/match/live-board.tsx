import { Crosshair, Flag, Skull } from "lucide-react";
import { type LiveState, type Team } from "@rcon/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { teamColor } from "@/components/shared/team";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function LiveBoard({ live }: { live: LiveState }) {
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
