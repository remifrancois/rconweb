import { Trophy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RankTable } from "@/features/rank/rank-table";
import { useT } from "@/lib/i18n";

export function TopPlayersCard({ serverId, onOpenTab }: { serverId: number; onOpenTab: (tab: string) => void }) {
  const { t } = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <Trophy className="size-4" /> {t("overview.topPlayers")}
          </span>
          <button type="button" className="text-xs font-normal text-muted-foreground hover:underline" onClick={() => onOpenTab("rank")}>
            {t("overview.fullRanking")}
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <RankTable serverId={serverId} compact />
      </CardContent>
    </Card>
  );
}

