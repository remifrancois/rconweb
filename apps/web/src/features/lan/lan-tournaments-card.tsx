import type { TournamentRecord } from "@rcon/shared";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n";

export function LanTournamentsCard({ eventId: id, tournaments }: { eventId: number; tournaments: TournamentRecord[] | undefined }) {
  const { t: tr } = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{tr("nav.tournaments")}</CardTitle>
        <CardDescription>{tr("lan.linkTournament")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {(tournaments ?? [])
          .filter((t) => t.lanEventId === id)
          .map((t) => (
            <Button key={t.id} variant="outline" size="sm" asChild>
              <Link to={`/tournaments/${t.id}`}>
                {t.name} <Badge variant="secondary">{tr(`tournaments.status.${t.status}`)}</Badge>
              </Link>
            </Button>
          ))}
      </CardContent>
    </Card>
  );
}

