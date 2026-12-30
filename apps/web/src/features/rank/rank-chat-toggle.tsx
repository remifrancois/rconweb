import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function RankChatToggle({ serverId }: { serverId: number }) {
  const canOperate = useCan("servers.control");
  const qc = useQueryClient();
  const { t } = useT();
  const q = useQuery({ queryKey: ["rank-chat", serverId], queryFn: () => api.rankChat(serverId) });
  const set = useMutation({
    mutationFn: (v: boolean) => api.setRankChat(serverId, v),
    onSuccess: (r) => {
      qc.setQueryData(["rank-chat", serverId], r);
      toast.success(r.enabled ? t("overview.rankChatOn") : t("overview.rankChatOff"));
    },
  });
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{t("overview.rankChatToggle")}</span>
      <Switch checked={!!q.data?.enabled} disabled={!canOperate || set.isPending} onCheckedChange={(v) => set.mutate(v)} />
    </label>
  );
}

