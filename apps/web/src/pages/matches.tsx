import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export function MatchesPage() {
  const q = useQuery({ queryKey: ["matches"], queryFn: api.matches, refetchInterval: 15_000 });
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Matches</h1>
        <p className="text-sm text-muted-foreground">Matches run from the panel, newest first.</p>
      </div>
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-44">Started</TableHead>
              <TableHead>Server</TableHead>
              <TableHead>Match</TableHead>
              <TableHead className="text-center">Score</TableHead>
              <TableHead>Format</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((m) => {
              const won1 = m.phase === "ended" && m.score1 > m.score2;
              const won2 = m.phase === "ended" && m.score2 > m.score1;
              return (
                <TableRow key={m.id}>
                  <TableCell className="font-mono text-xs text-muted-foreground">{new Date(m.startedAt).toLocaleString()}</TableCell>
                  <TableCell>
                    <Link to={`/servers/${m.serverId}`} className="hover:underline">
                      {m.serverName ?? `#${m.serverId}`}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <span className={cn(won1 && "font-semibold text-emerald-400")}>{m.settings.team1}</span>
                    <span className="text-muted-foreground"> vs </span>
                    <span className={cn(won2 && "font-semibold text-emerald-400")}>{m.settings.team2}</span>
                  </TableCell>
                  <TableCell className="text-center font-mono tabular-nums">
                    {m.score1} : {m.score2}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {m.settings.presetId}
                    {m.settings.map && ` · ${m.settings.map}`}
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.phase === "ended" ? "outline" : "default"}>{m.phase}</Badge>
                  </TableCell>
                </TableRow>
              );
            })}
            {q.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  No match yet. Start one from a server's Match tab.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
