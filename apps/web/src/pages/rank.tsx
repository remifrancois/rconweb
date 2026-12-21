import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RankSummaryCards, RankTable } from "@/components/rank-table";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";

export function RankPage() {
  const { data: servers = [] } = useServers();
  const isAdmin = useCan("admin");
  const qc = useQueryClient();
  const [serverId, setServerId] = useState("0");
  const reset = useMutation({
    mutationFn: () => api.resetRank(Number(serverId) || undefined),
    onSuccess: () => {
      toast.success("Stats reset");
      void qc.invalidateQueries({ queryKey: ["rank"] });
      void qc.invalidateQueries({ queryKey: ["rank-summary"] });
    },
  });

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rank</h1>
          <p className="text-sm text-muted-foreground">
            Player statistics from every server with live logs: kills, deaths, headshots, assists, bomb plays, rounds, weapons and an ELO-style skill. Bots and
            LAN ids are not ranked.
          </p>
        </div>
        <div className="flex gap-2">
          <Select value={serverId} onValueChange={setServerId}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">All servers</SelectItem>
              {servers.map((s) => (
                <SelectItem key={s.id} value={String(s.id)}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isAdmin && (
            <Button
              variant="outline"
              onClick={() => {
                if (confirm(Number(serverId) ? "Reset the stats of this server?" : "Reset ALL stats on every server?")) reset.mutate();
              }}
            >
              <Trash2 /> Reset
            </Button>
          )}
        </div>
      </div>
      <RankSummaryCards serverId={Number(serverId)} />
      <RankTable key={serverId} serverId={Number(serverId)} />
    </div>
  );
}
