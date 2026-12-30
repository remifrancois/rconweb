import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RankSummaryCards } from "@/features/rank/rank-summary-cards";
import { RankTable } from "@/features/rank/rank-table";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function RankPage() {
  const { data: servers = [] } = useServers();
  const canManage = useCan("rank.manage");
  const qc = useQueryClient();
  const [serverId, setServerId] = useState("0");
  const { t } = useT();
  const reset = useMutation({
    mutationFn: () => api.resetRank(Number(serverId) || undefined),
    onSuccess: () => {
      toast.success(t("rank.resetDone"));
      void qc.invalidateQueries({ queryKey: ["rank"] });
      void qc.invalidateQueries({ queryKey: ["rank-summary"] });
    },
  });

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.rank")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("rank.pageDescription")}
          </p>
        </div>
        <div className="flex gap-2">
          <Select value={serverId} onValueChange={setServerId}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">{t("rank.allServers")}</SelectItem>
              {servers.map((s) => (
                <SelectItem key={s.id} value={String(s.id)}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canManage && (
            <Button
              variant="outline"
              onClick={() => {
                if (confirm(Number(serverId) ? t("rank.resetServerConfirm") : t("rank.resetAllConfirm"))) reset.mutate();
              }}
            >
              <Trash2 /> {t("rank.reset")}
            </Button>
          )}
        </div>
      </div>
      <RankSummaryCards serverId={Number(serverId)} />
      <RankTable key={serverId} serverId={Number(serverId)} />
    </div>
  );
}
