import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function RankSummaryCards({ serverId }: { serverId: number }) {
  const q = useQuery({ queryKey: ["rank-summary", serverId], queryFn: () => api.rankSummary(serverId), refetchInterval: 30_000 });
  const s = q.data;
  const { t } = useT();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Stat label={t("rank.rankedPlayers")} value={s?.players ?? 0} />
      <Stat label={t("rank.killsRecorded")} value={s?.kills ?? 0} />
      <Card className="py-3">
        <CardContent className="px-4">
          <div className="text-xs text-muted-foreground">{t("rank.topWeapons")}</div>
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
  const { formatNumber } = useT();
  return (
    <Card className="py-3">
      <CardContent className="px-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold tabular-nums">{formatNumber(value)}</div>
      </CardContent>
    </Card>
  );
}
