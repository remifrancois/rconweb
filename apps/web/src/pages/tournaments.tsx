import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trophy } from "lucide-react";
import { champion } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GameBadge } from "@/components/server-bits";
import { FORMAT_LABEL, TournamentFormDialog } from "@/components/tournament-form";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";

export function TournamentsPage() {
  const isAdmin = useCan("admin");
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tournaments</h1>
          <p className="text-sm text-muted-foreground">Single and double elimination, round robin groups and Swiss. The panel runs vetoes, starts each game on a free server and moves the bracket on.</p>
        </div>
        {isAdmin && (
          <TournamentFormDialog
            onSaved={(t) => navigate(`/tournaments/${t.id}`)}
            trigger={
              <Button>
                <Plus /> New tournament
              </Button>
            }
          />
        )}
      </div>
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No tournament yet.</p>}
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
                    {FORMAT_LABEL[t.format]} · BO{t.options.bestOf} · {t.teams.length} teams
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center gap-2 text-sm">
                  <Badge variant={t.status === "running" ? "default" : "outline"}>{t.status}</Badge>
                  {t.data && (
                    <span className="text-muted-foreground">
                      {done}/{total} series played{live ? ` · ${live} live` : ""}
                    </span>
                  )}
                  {champ && (
                    <span className="ml-auto flex items-center gap-1 font-medium text-amber-400">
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
