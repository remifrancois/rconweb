import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { cvarsFor, type GameId, type QuickCvar } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT, type TKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const GROUPS: QuickCvar["group"][] = ["economy", "round", "physics", "rules", "bots"];
const truthy = (v: string | undefined) => v === "1" || v === "true";

/** One-click server cvars (start money, gravity, round time…) with their current values. */
export function QuickSettings({ serverId, game }: { serverId: number; game: GameId }) {
  const { t } = useT();
  const canOperate = useCan("servers.control");
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const cvars = cvarsFor(game);

  // Current values are read from the server as soon as the card opens (the route needs operator).
  const read = useQuery({ queryKey: ["cvars", serverId], queryFn: () => api.cvars(serverId), enabled: canOperate, staleTime: 30_000 });
  const values: Record<string, string> = read.data?.values ?? {};
  const reload = () => {
    setDrafts({});
    void read.refetch().then((r) => r.error && toast.error(r.error.message));
  };
  const set = useMutation({
    mutationFn: (v: { name: string; value: number | boolean }) => api.setCvar(serverId, v.name, v.value),
    onSuccess: (r) => {
      if (!r.ok) return toast.error(r.error ?? "RCON");
      qc.setQueryData<{ values: Record<string, string> }>(["cvars", serverId], (old) => ({ values: { ...(old?.values ?? {}), [r.name]: r.value } }));
      setDrafts((x) => {
        const n = { ...x };
        delete n[r.name];
        return n;
      });
      toast.success(t("qs.saved", { name: r.name, value: r.value }));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal className="size-4" /> {t("qs.title")}
            </CardTitle>
            <CardDescription>{t("qs.description")}</CardDescription>
          </div>
          <Button variant="outline" size="sm" disabled={!canOperate || read.isFetching} onClick={reload}>
            {read.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("qs.read")}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-5">
        {GROUPS.map((g) => {
          const list = cvars.filter((c) => c.group === g);
          if (!list.length) return null;
          return (
            <section key={g} className="grid gap-2">
              <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`qs.g_${g}` as TKey)}</h4>
              <div className="grid gap-2 lg:grid-cols-2">
                {list.map((c) => {
                  const current = values[c.name];
                  const draft = drafts[c.name] ?? current ?? "";
                  return (
                    <div key={c.name} className="grid gap-1.5 rounded-lg border p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-medium">{c.name}</div>
                          <div className="text-xs text-muted-foreground">{t(`qs.cvar.${c.name}` as TKey)}</div>
                        </div>
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={t("qs.current")}>
                          {current ?? (read.isFetching ? "…" : t("qs.unknown"))}
                        </span>
                      </div>
                      {c.type === "bool" ? (
                        <label className="flex items-center gap-2 text-sm">
                          <Switch checked={truthy(current)} disabled={!canOperate || set.isPending} onCheckedChange={(v) => set.mutate({ name: c.name, value: v })} />
                          {truthy(current) ? t("qs.on") : t("qs.off")}
                        </label>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Input
                            className="h-7 w-24 font-mono text-xs"
                            type="number"
                            min={c.min}
                            max={c.max}
                            step={c.step}
                            value={draft}
                            onChange={(e) => setDrafts((x) => ({ ...x, [c.name]: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && draft !== "") set.mutate({ name: c.name, value: Number(draft) });
                            }}
                          />
                          <Button size="xs" variant="secondary" disabled={!canOperate || draft === "" || set.isPending} onClick={() => set.mutate({ name: c.name, value: Number(draft) })}>
                            {t("qs.set")}
                          </Button>
                          {c.presets?.map((p) => (
                            <button
                              key={p}
                              type="button"
                              disabled={!canOperate || set.isPending}
                              onClick={() => set.mutate({ name: c.name, value: p })}
                              className={cn(
                                "rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors hover:border-primary disabled:opacity-50",
                                current !== undefined && Number(current) === p && "border-primary bg-primary/10",
                              )}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
