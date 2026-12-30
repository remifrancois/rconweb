import { useState } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { champion, type TournamentMatch } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bracket } from "@/features/tournaments/bracket";
import { TournamentMatchDialog } from "@/features/tournaments/tournament-match-dialog";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";
import { TournamentHeader } from "@/features/tournaments/tournament-header";
import { TeamsEditor } from "@/features/tournaments/teams-editor";

export function TournamentPage() {
  const id = Number(useParams().id);
  const canManage = useCan("tournaments.manage");
  const q = useQuery({ queryKey: ["tournament", id], queryFn: () => api.tournament(id) });
  const [openId, setOpenId] = useState<string | null>(null);
  const { t: tr, tx } = useT();
  const t = q.data;

  if (!t) return <Skeleton className="mx-auto h-40 max-w-7xl rounded-xl" />;
  const champ = t.data ? champion(t.data) : null;
  const open: TournamentMatch | null = t.data?.matches.find((m) => m.id === openId) ?? null;
  const live = t.data?.matches.filter((m) => m.status === "live") ?? [];
  const ready = t.data?.matches.filter((m) => m.status === "ready") ?? [];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <TournamentHeader t={t} />

      {champ && (
        <Card className="border-amber-500/40 bg-amber-500/5 py-4">
          <CardContent className="flex items-center gap-3 px-5 text-lg">
            <Trophy className="size-6 text-amber-600 dark:text-amber-400" /> {tr("tournament.champion")} <span className="font-semibold">{t.teams.find((x) => x.id === champ)?.name}</span>
          </CardContent>
        </Card>
      )}

      {t.data && (live.length > 0 || ready.length > 0) && (
        <Card className="py-4">
          <CardContent className="flex flex-wrap items-center gap-2 px-5 text-sm">
            <span className="text-muted-foreground">{tr("tournament.upNext")}</span>
            {[...live, ...ready].slice(0, 8).map((m) => (
              <Button key={m.id} size="sm" variant={m.status === "live" ? "default" : "outline"} onClick={() => setOpenId(m.id)}>
                {m.status === "live" && <span className="size-1.5 rounded-full bg-emerald-300" />}
                {matchLabel(tx, m.label)}{tr("users.helpSeparator")}
                {t.teams.find((x) => x.id === m.slots[0].teamId)?.name} {tr("common.vs")} {t.teams.find((x) => x.id === m.slots[1].teamId)?.name}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={t.data ? "bracket" : "teams"}>
        <TabsList>
          <TabsTrigger value="bracket" disabled={!t.data}>
            {tr("tournament.bracketTab")}
          </TabsTrigger>
          <TabsTrigger value="teams">{tr("tournament.teamsTab", { n: t.teams.length })}</TabsTrigger>
        </TabsList>
        <TabsContent value="bracket" className="mt-3">
          {t.data ? <Bracket t={t} onOpen={(m) => setOpenId(m.id)} /> : null}
        </TabsContent>
        <TabsContent value="teams" className="mt-3">
          <TeamsEditor key={t.updatedAt} tournamentId={t.id} input={{ name: t.name, game: t.game, format: t.format, teams: t.teams, options: t.options, settings: t.settings, lanEventId: t.lanEventId }} locked={t.status !== "draft" || !canManage} />
        </TabsContent>
      </Tabs>

      <TournamentMatchDialog t={t} match={open} onClose={() => setOpenId(null)} />
    </div>
  );
}
