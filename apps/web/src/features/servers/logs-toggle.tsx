import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Radio } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function LogsToggle({ serverId, overRcon, enabled, lastLogAt, disabled }: { serverId: number; overRcon: boolean; enabled: boolean; lastLogAt: string | null; disabled: boolean }) {
  const canOperate = useCan("servers.control", "matches.run");
  const qc = useQueryClient();
  const { t, formatTime } = useT();
  const toggle = useMutation({
    mutationFn: (on: boolean) => api.setLogs(serverId, on),
    onSuccess: (r, on) => {
      if (r.ok) toast.success(on ? t("servers.logsOn") : t("servers.logsOff"));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
      void qc.invalidateQueries({ queryKey: ["live", serverId] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const fresh = lastLogAt && Date.now() - new Date(lastLogAt).getTime() < 120_000;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <label className="mr-1 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs">
          <Radio className={cn("size-3.5", enabled ? (fresh ? "text-emerald-500" : "text-amber-500") : "text-muted-foreground")} />
          {t("overview.liveLogs")}
          <Switch checked={enabled} disabled={!canOperate || disabled || toggle.isPending} onCheckedChange={(v) => toggle.mutate(v)} />
        </label>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        {t(overRcon ? "servers.logsTooltipStream" : "servers.logsTooltip")}
        {enabled && <span className="block">{lastLogAt ? t("servers.lastLine", { time: formatTime(lastLogAt) }) : t("servers.noLineYet")}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
