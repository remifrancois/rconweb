import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trophy } from "lucide-react";
import { champion } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GameBadge } from "@/components/shared/server-bits";
import { FORMAT_LABEL } from "@/features/tournaments/tournament-form-utils";
import { TournamentFormDialog } from "@/features/tournaments/tournament-form";
import { useCreateIntent } from "@/features/intro/create-intent";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function TournamentsPage() {
  const canManage = useCan("tournaments.manage");
  const navigate = useNavigate();
  const create = useCreateIntent();
  const q = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });
  const { t: tr, tp } = useT();

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{tr("nav.tournaments")}</h1>
          <p className="text-sm text-muted-foreground">{tr("tournaments.subtitle")}</p>
        </div>
        {canManage && (
          <TournamentFormDialog
            defaultOpen={create}
            onSaved={(t) => navigate(`/tournaments/${t.id}`)}
            trigger={
              <Button>
                <Plus /> {tr("tournaments.new")}
              </Button>
            }
          />
        )}
      </div>
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">{tr("tournaments.empty")}</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {q.data?.map((t) => {
          const champ = t.data ? champion(t.data) : null;
          const live = t.data?.matches.filter((m) => m.status === "live").length ?? 0;
          const done = t.data?.matches.filter((m) => m.status === "done" && !m.bye).length ?? 0;
          const total = t.data?.matches.filter((m) => !m.bye).length ?? 0;
          return (
            <Link key={t.id} to={`/tournaments/${t.id}`}>
              <Card className="h-full transition-colors hover:border-primary/50">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="truncate text-base">{t.name}</CardTitle>
                    <GameBadge game={t.game} />
                  </div>
                  <CardDescription>
                    {tr(FORMAT_LABEL[t.format])} · BO{t.options.bestOf} · {tp("tournaments.teamCount", t.teams.length)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center gap-2 text-sm">
                  <Badge variant={t.status === "running" ? "default" : "outline"}>{tr(`tournaments.status.${t.status}`)}</Badge>
                  {t.data && (
                    <span className="text-muted-foreground">
                      {tr("tournaments.seriesPlayed", { done, total })}
                      {live ? ` · ${tr("tournaments.liveCount", { n: live })}` : ""}
                    </span>
                  )}
                  {champ && (
                    <span className="ml-auto flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                      <Trophy className="size-4" /> {t.teams.find((x) => x.id === champ)?.name}
                    </span>
                  )}
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
