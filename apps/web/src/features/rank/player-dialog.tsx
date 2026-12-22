import { useQuery } from "@tanstack/react-query";
import { Crosshair } from "lucide-react";
import type { PlayerStats } from "@rcon/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { kd, hs, hours } from "@/features/rank/rank-stats";

export function PlayerDialog({ player, serverId, onClose }: { player: PlayerStats | null; serverId: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ["rank-player", player?.steamId, serverId], queryFn: () => api.rankPlayer(player!.steamId, serverId), enabled: !!player });
  const p = q.data;
  const { t, lang, formatDate } = useT();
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
                [t("rank.rank"), `#${p.rank}/${p.total}`],
                [t("rank.skill"), p.skill],
                ["K/D", kd(p)],
                ["HS", hs(p)],
                [t("rank.kills"), p.kills],
                [t("rank.deaths"), p.deaths],
                [t("rank.assists"), p.assists],
                [t("rank.roundsWon"), `${p.roundsWon}/${p.rounds}`],
                [t("rank.plants"), p.plants],
                [t("rank.defuses"), p.defuses],
                [t("rank.playtime"), hours(p.playtimeSec, lang)],
                [t("rank.lastSeen"), formatDate(p.lastSeen)],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg bg-muted/50 p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">{k}</div>
                  <div className="font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Crosshair className="size-4" /> {t("rank.weapons")}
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
