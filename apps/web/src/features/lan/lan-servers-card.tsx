import type { ServerView } from "@/lib/api";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GameBadge, PingText, StatusDot } from "@/components/shared/server-bits";
import { useT } from "@/lib/i18n";

export function LanServersCard({ evServers }: { evServers: ServerView[] }) {
  const { t: tr } = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{tr("lan.servers", { n: evServers.length })}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2">
        {evServers.map((s) => (
          <Link key={s.id} to={`/servers/${s.id}`} className="flex items-center gap-2 rounded-lg border p-2.5 text-sm hover:border-primary/50">
            <StatusDot status={s.status} />
            <span className="flex-1 truncate font-medium">{s.name}</span>
            <span className="text-xs text-muted-foreground">{s.status?.info ? `${s.status.info.map} · ${s.status.info.players}/${s.status.info.maxPlayers}` : tr("lan.offline")}</span>
            <PingText ping={s.status?.ping} />
            <GameBadge game={s.game} />
          </Link>
        ))}
        {evServers.length === 0 && <p className="text-sm text-muted-foreground">{tr("lan.noServers")}</p>}
      </CardContent>
    </Card>
  );
}

