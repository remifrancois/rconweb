import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { CloudDownload, Loader2, Search } from "lucide-react";
import { GAMES, type GameId } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";

export function MapsPanel({ serverId, game, currentMap }: { serverId: number; game: GameId; currentMap?: string }) {
  const canOperate = useCan("operator");
  const [filter, setFilter] = useState("");
  const [serverMaps, setServerMaps] = useState<string[] | null>(null);
  const [workshop, setWorkshop] = useState("");

  const load = useMutation({
    mutationFn: () => api.maps(serverId),
    onSuccess: (r) => {
      setServerMaps(r.maps);
      toast.success(`${r.maps.length} maps found on the server`);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const change = useMutation({
    mutationFn: (v: { actionId: string; params: Record<string, unknown> }) => api.action(serverId, v.actionId, v.params),
    onSuccess: (r, v) => {
      if (r.ok) toast.success(`Loading ${String(v.params.map ?? v.params.id)}`);
      else toast.error(r.results.find((x) => !x.ok)?.error ?? "Failed");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const maps = useMemo(() => {
    const all = serverMaps ?? GAMES[game].maps;
    const f = filter.toLowerCase();
    return [...new Set(all)].filter((m) => m.toLowerCase().includes(f));
  }, [serverMaps, game, filter]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Filter maps…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <Button variant="outline" onClick={() => load.mutate()} disabled={!canOperate || load.isPending}>
          {load.isPending ? <Loader2 className="animate-spin" /> : <CloudDownload />}
          {serverMaps ? "Reload from server" : "Load maps from server"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {serverMaps ? "Maps reported by the server (maps *)." : "Stock maps for this game. Load the server's list to see custom maps."} Click a map to change level.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {maps.map((m) => (
          <button
            key={m}
            type="button"
            disabled={!canOperate || change.isPending}
            onClick={() => change.mutate({ actionId: "changelevel", params: { map: m } })}
            className={cn(
              "group relative flex h-16 items-end overflow-hidden rounded-lg border bg-gradient-to-br from-muted to-background p-2 text-left text-sm font-medium transition hover:border-primary disabled:opacity-50",
              m === currentMap && "border-primary ring-1 ring-primary",
            )}
          >
            <span className="absolute top-1.5 right-2 text-[10px] font-normal uppercase text-muted-foreground">{m.split("_")[0]}</span>
            <span className="truncate">{m.split("_").slice(1).join("_") || m}</span>
            {m === currentMap && <span className="absolute top-1.5 left-2 text-[10px] text-primary">current</span>}
          </button>
        ))}
      </div>

      {game === "cs2" && (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Steam Workshop</CardTitle>
            <CardDescription className="text-xs">Host a workshop map or collection by its id (the number in the workshop URL).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 px-4">
            <Input className="max-w-xs font-mono" placeholder="3070284539" value={workshop} onChange={(e) => setWorkshop(e.target.value.replace(/\D/g, ""))} />
            <Button variant="secondary" disabled={!canOperate || !workshop} onClick={() => change.mutate({ actionId: "workshop-map", params: { id: workshop } })}>
              Host map
            </Button>
            <Button variant="outline" disabled={!canOperate || !workshop} onClick={() => change.mutate({ actionId: "workshop-collection", params: { id: workshop } })}>
              Host collection
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
