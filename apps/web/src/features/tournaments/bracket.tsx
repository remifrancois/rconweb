import { standings, type BracketKind, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";

export function MatchBox({ t, m, onOpen }: { t: TournamentRecord; m: TournamentMatch; onOpen: (m: TournamentMatch) => void }) {
  const { t: tr, tx } = useT();
  const name = (id: string | null, i: 0 | 1) => {
    if (id) return t.teams.find((x) => x.id === id)?.name ?? id;
    const from = m.slots[i].from;
    return from ? tr(from.result === "winner" ? "bracket.winnerOf" : "bracket.loserOf", { id: from.matchId }) : m.bye ? tr("bracket.bye") : tr("bracket.tbd");
  };
  const wins = (i: 0 | 1) => m.maps.filter((x) => x.winnerId && x.winnerId === m.slots[i].teamId).length;
  const single = m.bestOf === 1 && m.maps[0];
  return (
    <button
      type="button"
      onClick={() => onOpen(m)}
      className={cn(
        "grid w-56 gap-0.5 rounded-lg border bg-card p-2 text-left text-sm transition hover:border-primary",
        m.status === "live" && "border-emerald-500/60 ring-1 ring-emerald-500/40",
        m.bye && "opacity-50",
      )}
    >
      <div className="flex items-center justify-between text-[10px] uppercase text-muted-foreground">
        <span className="truncate">{matchLabel(tx, m.label)}</span>
        <span className="flex gap-1">
          {m.status === "live" && <Badge className="h-4 px-1 text-[9px]">{tr("bracket.live")}</Badge>}
          {m.bestOf > 1 && <span>BO{m.bestOf}</span>}
        </span>
      </div>
      {([0, 1] as const).map((i) => {
        const id = m.slots[i].teamId;
        const won = m.winnerId !== null && m.winnerId === id;
        return (
          <div key={i} className={cn("flex items-center justify-between gap-2", won && "font-semibold text-emerald-600 dark:text-emerald-400", !id && "text-muted-foreground")}>
            <span className="truncate">{name(id, i)}</span>
            <span className="font-mono tabular-nums">{m.maps.length ? (single ? (i === 0 ? m.maps[0]!.score1 : m.maps[0]!.score2) : wins(i)) : ""}</span>
          </div>
        );
      })}
    </button>
  );
}

function Columns({ t, matches, onOpen }: { t: TournamentRecord; matches: TournamentMatch[]; onOpen: (m: TournamentMatch) => void }) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="flex gap-6 overflow-x-auto pb-2">
      {rounds.map((r) => (
        <div key={r} className="flex flex-col justify-around gap-3">
          {matches
            .filter((m) => m.round === r)
            .map((m) => (
              <MatchBox key={m.id} t={t} m={m} onOpen={onOpen} />
            ))}
        </div>
      ))}
    </div>
  );
}

export function Bracket({ t, onOpen }: { t: TournamentRecord; onOpen: (m: TournamentMatch) => void }) {
  const d = t.data!;
  const by = (k: BracketKind) => d.matches.filter((m) => m.bracket === k);
  const { t: tr } = useT();
  if (t.format === "single-elim" || t.format === "double-elim") {
    return (
      <div className="grid gap-6">
        <section className="grid gap-2">
          {t.format === "double-elim" && <h3 className="text-sm font-medium text-muted-foreground">{tr("bracket.upper")}</h3>}
          <Columns t={t} matches={by("winners")} onOpen={onOpen} />
        </section>
        {by("losers").length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-sm font-medium text-muted-foreground">{tr("bracket.lower")}</h3>
            <Columns t={t} matches={by("losers")} onOpen={onOpen} />
          </section>
        )}
        {(by("grand-final").length > 0 || by("third-place").length > 0) && (
          <section className="grid gap-2">
            <h3 className="text-sm font-medium text-muted-foreground">{tr("bracket.finals")}</h3>
            <div className="flex flex-wrap gap-4">
              {[...by("grand-final"), ...by("third-place")].map((m) => (
                <MatchBox key={m.id} t={t} m={m} onOpen={onOpen} />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }
  if (t.format === "round-robin") {
    const groups = [...new Set(d.matches.map((m) => m.group ?? "A"))].sort();
    return (
      <div className="grid gap-8">
        {groups.map((g) => (
          <section key={g} className="grid gap-3 lg:grid-cols-[22rem_1fr]">
            <div className="grid content-start gap-2">
              <h3 className="text-sm font-medium">{tr("bracket.group", { g })}</h3>
              <StandingsTable t={t} group={g} />
            </div>
            <Columns t={t} matches={d.matches.filter((m) => (m.group ?? "A") === g)} onOpen={onOpen} />
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <div className="grid content-start gap-2">
        <h3 className="text-sm font-medium">{tr("bracket.standings")}</h3>
        <StandingsTable t={t} swiss />
      </div>
      <Columns t={t} matches={by("swiss")} onOpen={onOpen} />
    </div>
  );
}

export function StandingsTable({ t, group, swiss }: { t: TournamentRecord; group?: string; swiss?: boolean }) {
  const rows = standings(t.data!, group);
  const name = (id: string) => t.teams.find((x) => x.id === id)?.name ?? id;
  const { t: tr } = useT();
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">#</TableHead>
            <TableHead>{tr("bracket.team")}</TableHead>
            <TableHead className="text-right">{swiss ? tr("bracket.wl") : tr("bracket.wld")}</TableHead>
            <TableHead className="text-right">{tr("serverTabs.maps")}</TableHead>
            <TableHead className="text-right">{swiss ? tr("bracket.buchholz") : tr("bracket.points")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.teamId}>
              <TableCell className="font-mono">{r.rank}</TableCell>
              <TableCell className="font-medium">{name(r.teamId)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {r.wins}-{r.losses}
                {swiss ? "" : `-${r.draws}`}
              </TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">
                {r.mapWins}-{r.mapLosses}
              </TableCell>
              <TableCell className="text-right tabular-nums">{swiss ? r.buchholz : r.points}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
