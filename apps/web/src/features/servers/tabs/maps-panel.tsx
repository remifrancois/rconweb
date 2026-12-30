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
import { useT } from "@/lib/i18n";
import { mapCatalog, cleanMapName, mapParts } from "@/lib/maps";
import { MapImage } from "@/components/map-image";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export function MapsPanel({ serverId, serverName, game, currentMap }: { serverId: number; serverName: string; game: GameId; currentMap?: string }) {
  const canOperate = useCan("servers.control");
  const [filter, setFilter] = useState("");
  const [serverMaps, setServerMaps] = useState<string[] | null>(null);
  const [workshop, setWorkshop] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const { t, tp } = useT();

  const load = useMutation({
    mutationFn: () => api.maps(serverId),
    onSuccess: (r) => {
      setServerMaps(r.maps);
      toast.success(tp("maps.found", r.maps.length));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const change = useMutation({
    mutationFn: (v: { actionId: string; params: Record<string, unknown> }) => api.action(serverId, v.actionId, v.params),
    onSuccess: (r, v) => {
      if (r.ok) toast.success(t("maps.loading", { map: String(v.params.map ?? v.params.id) }));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const maps = useMemo(() => {
    const all = serverMaps ?? [...GAMES[game].maps, ...mapCatalog(game)];
    const f = filter.toLowerCase();
    return [...new Set(all)].filter((m) => m.toLowerCase().includes(f));
  }, [serverMaps, game, filter]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder={t("maps.filter")} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <Button variant="outline" onClick={() => load.mutate()} disabled={!canOperate || load.isPending}>
          {load.isPending ? <Loader2 className="animate-spin" /> : <CloudDownload />}
          {serverMaps ? t("maps.reload") : t("maps.load")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {serverMaps ? t("maps.fromServer") : t("maps.stock")} {t("maps.clickToChange")}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {maps.map((m) => (
          <button
            key={m}
            type="button"
            disabled={!canOperate || change.isPending}
            onClick={() => setPending(m)}
            className={cn(
              "group relative aspect-[4/3] overflow-hidden rounded-lg border bg-card text-left text-sm font-medium transition hover:border-primary disabled:opacity-50",
              cleanMapName(m) === cleanMapName(currentMap ?? "") && "border-primary ring-2 ring-primary",
            )}
          >
            <MapImage game={game} map={m} className="absolute inset-0" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
            {mapParts(m, game).type && <span className="absolute top-1.5 right-2 rounded bg-black/60 px-1 text-[10px] font-normal text-white/80 uppercase">{mapParts(m, game).type}</span>}
            <span className="absolute inset-x-2 bottom-1.5 truncate text-white drop-shadow">{mapParts(m, game).name}</span>
            {cleanMapName(m) === cleanMapName(currentMap ?? "") && <span className="absolute top-1.5 left-2 rounded bg-white px-1 text-[10px] text-black">{t("maps.current")}</span>}
          </button>
        ))}
      </div>

      {game === "cs2" && (
        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Steam Workshop</CardTitle>
            <CardDescription className="text-xs">{t("maps.workshopDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 px-4">
            <Input className="max-w-xs font-mono" placeholder="3070284539" value={workshop} onChange={(e) => setWorkshop(e.target.value.replace(/\D/g, ""))} />
            <Button variant="secondary" disabled={!canOperate || !workshop} onClick={() => change.mutate({ actionId: "workshop-map", params: { id: workshop } })}>
              {t("maps.hostMap")}
            </Button>
            <Button variant="outline" disabled={!canOperate || !workshop} onClick={() => change.mutate({ actionId: "workshop-collection", params: { id: workshop } })}>
              {t("maps.hostCollection")}
            </Button>
          </CardContent>
        </Card>
      )}
      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("maps.confirmTitle", { map: pending ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {pending && cleanMapName(pending) === cleanMapName(currentMap ?? "")
                ? t("maps.confirmCurrent", { map: pending })
                : t("maps.confirmDescription", { server: serverName, map: pending ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pending && <MapImage game={game} map={pending} className="aspect-video w-full rounded-md border" />}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) change.mutate({ actionId: "changelevel", params: { map: pending } });
                setPending(null);
              }}
            >
              {t("maps.confirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
