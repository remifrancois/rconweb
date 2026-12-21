import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Crosshair, Search, Trophy } from "lucide-react";
import type { PlayerStats } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const PAGE = 25;
export const kd = (p: Pick<PlayerStats, "kills" | "deaths">) => (p.kills / Math.max(1, p.deaths)).toFixed(2);
export const hs = (p: Pick<PlayerStats, "kills" | "headshots">) => `${Math.round((p.headshots / Math.max(1, p.kills)) * 100)}%`;
export const hours = (sec: number) => (sec >= 3600 ? `${(sec / 3600).toFixed(1)} h` : `${Math.round(sec / 60)} min`);

export function RankSummaryCards({ serverId }: { serverId: number }) {
  const q = useQuery({ queryKey: ["rank-summary", serverId], queryFn: () => api.rankSummary(serverId), refetchInterval: 30_000 });
  const s = q.data;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Stat label="Ranked players" value={s?.players ?? 0} />
      <Stat label="Kills recorded" value={s?.kills ?? 0} />
      <Card className="py-3">
        <CardContent className="px-4">
          <div className="text-xs text-muted-foreground">Top weapons</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(s?.topWeapons ?? []).slice(0, 5).map((w) => (
              <span key={w.weapon} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                {w.weapon} <span className="text-muted-foreground">{w.kills}</span>
              </span>
            ))}
            {!s?.topWeapons.length && <span className="text-sm text-muted-foreground">—</span>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="py-3">
      <CardContent className="px-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
      </CardContent>
    </Card>
  );
}

export function RankTable({ serverId, compact = false }: { serverId: number; compact?: boolean }) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("skill");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<PlayerStats | null>(null);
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
            <Input className="pl-8" placeholder="Player name or SteamID, then Enter" value={q} onChange={(e) => setQ(e.target.value)} />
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
              <SelectItem value="skill">Sort by skill</SelectItem>
              <SelectItem value="kills">Sort by kills</SelectItem>
              <SelectItem value="kd">Sort by K/D</SelectItem>
              <SelectItem value="hs">Sort by HS %</SelectItem>
              <SelectItem value="playtime">Sort by playtime</SelectItem>
            </SelectContent>
          </Select>
        </form>
      )}
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">#</TableHead>
              <TableHead>Player</TableHead>
              <TableHead className="text-right">Skill</TableHead>
              <TableHead className="text-right">K</TableHead>
              <TableHead className="text-right">D</TableHead>
              <TableHead className="text-right">K/D</TableHead>
              <TableHead className="text-right">HS</TableHead>
              {!compact && <TableHead className="text-right">Rounds won</TableHead>}
              {!compact && <TableHead className="text-right">Time</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.steamId} className="cursor-pointer" onClick={() => setOpen(p)}>
                <TableCell className={cn("font-mono", p.rank <= 3 && "font-bold text-amber-400")}>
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
                {!compact && <TableCell className="text-right text-muted-foreground">{hours(p.playtimeSec)}</TableCell>}
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={compact ? 7 : 9} className="py-8 text-center text-muted-foreground">
                  No stats yet. Stats are built from live logs: turn them on for your servers.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {!compact && total > limit && (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          {page * limit + 1}–{Math.min(total, (page + 1) * limit)} of {total}
          <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" disabled={(page + 1) * limit >= total} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      )}
      <PlayerDialog player={open} serverId={serverId} onClose={() => setOpen(null)} />
    </div>
  );
}

function PlayerDialog({ player, serverId, onClose }: { player: PlayerStats | null; serverId: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ["rank-player", player?.steamId, serverId], queryFn: () => api.rankPlayer(player!.steamId, serverId), enabled: !!player });
  const p = q.data;
  return (
    <Dialog open={!!player} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{player?.name}</DialogTitle>
          <DialogDescription className="font-mono text-xs">{player?.steamId}</DialogDescription>
        </DialogHeader>
        {p && (
          <div className="grid gap-4">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                ["Rank", `#${p.rank}/${p.total}`],
                ["Skill", p.skill],
                ["K/D", kd(p)],
                ["HS", hs(p)],
                ["Kills", p.kills],
                ["Deaths", p.deaths],
                ["Assists", p.assists],
                ["Rounds won", `${p.roundsWon}/${p.rounds}`],
                ["Plants", p.plants],
                ["Defuses", p.defuses],
                ["Playtime", hours(p.playtimeSec)],
                ["Last seen", new Date(p.lastSeen).toLocaleDateString()],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg bg-muted/50 p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">{k}</div>
                  <div className="font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Crosshair className="size-4" /> Weapons
              </div>
              <div className="grid gap-1">
                {p.weapons.map((w) => (
                  <div key={w.weapon} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-2 text-sm">
                    <span className="font-mono text-xs">{w.weapon}</span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-primary" style={{ width: `${(w.kills / Math.max(1, p.weapons[0]!.kills)) * 100}%` }} />
                    </div>
                    <span className="text-right tabular-nums text-muted-foreground">
                      {w.kills} ({Math.round((w.headshots / Math.max(1, w.kills)) * 100)}% HS)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
