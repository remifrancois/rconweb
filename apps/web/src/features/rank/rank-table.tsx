import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, Trophy } from "lucide-react";
import type { PlayerStats } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { kd, hs, hours } from "@/features/rank/rank-stats";
import { PlayerDialog } from "@/features/rank/player-dialog";

const PAGE = 25;

export function RankTable({ serverId, compact = false }: { serverId: number; compact?: boolean }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("skill");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<PlayerStats | null>(null);
  const { t, lang } = useT();
  const limit = compact ? 5 : PAGE;
  const data = useQuery({
    queryKey: ["rank", serverId, search, sort, page, limit],
    queryFn: () => api.rank({ serverId, q: search || undefined, sort, limit, offset: page * limit }),
    refetchInterval: 30_000,
  });
  const rows = data.data?.rows ?? [];
  const total = data.data?.total ?? 0;

  return (
    <div className="grid gap-3">
      {!compact && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setSearch(q.trim());
          }}
        >
          <div className="relative min-w-56 flex-1">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder={t("rank.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select
            value={sort}
            onValueChange={(v) => {
              setSort(v);
              setPage(0);
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="skill">{t("rank.sortSkill")}</SelectItem>
              <SelectItem value="kills">{t("rank.sortKills")}</SelectItem>
              <SelectItem value="kd">{t("rank.sortKd")}</SelectItem>
              <SelectItem value="hs">{t("rank.sortHs")}</SelectItem>
              <SelectItem value="playtime">{t("rank.sortPlaytime")}</SelectItem>
            </SelectContent>
          </Select>
        </form>
      )}
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">#</TableHead>
              <TableHead>{t("match.player")}</TableHead>
              <TableHead className="text-right">{t("rank.skill")}</TableHead>
              <TableHead className="text-right">K</TableHead>
              <TableHead className="text-right">D</TableHead>
              <TableHead className="text-right">K/D</TableHead>
              <TableHead className="text-right">HS</TableHead>
              {!compact && <TableHead className="text-right">{t("rank.roundsWon")}</TableHead>}
              {!compact && <TableHead className="text-right">{t("players.time")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.steamId} className="cursor-pointer" onClick={() => setOpen(p)}>
                <TableCell className={cn("font-mono", p.rank <= 3 && "font-bold text-amber-600 dark:text-amber-400")}>
                  {p.rank <= 3 ? <Trophy className="inline size-3.5" /> : null} {p.rank}
                </TableCell>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{p.skill}</TableCell>
                <TableCell className="text-right tabular-nums">{p.kills}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{p.deaths}</TableCell>
                <TableCell className="text-right tabular-nums">{kd(p)}</TableCell>
                <TableCell className="text-right tabular-nums">{hs(p)}</TableCell>
                {!compact && (
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {p.roundsWon}/{p.rounds}
                  </TableCell>
                )}
                {!compact && <TableCell className="text-right text-muted-foreground">{hours(p.playtimeSec, lang)}</TableCell>}
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={compact ? 7 : 9} className="py-8 text-center text-muted-foreground">
                  {t("rank.empty")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {!compact && total > limit && (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          {t("rank.pageRange", { from: page * limit + 1, to: Math.min(total, (page + 1) * limit), total })}
          <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label={t("rank.prevPage")}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" disabled={(page + 1) * limit >= total} onClick={() => setPage((p) => p + 1)} aria-label={t("rank.nextPage")}>
            <ChevronRight />
          </Button>
        </div>
      )}
      <PlayerDialog player={open} serverId={serverId} onClose={() => setOpen(null)} />
    </div>
  );
}
