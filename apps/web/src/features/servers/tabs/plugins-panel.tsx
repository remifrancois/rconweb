import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type PluginAction } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { AmxSayCard } from "@/features/servers/tabs/plugins/amx-say-card";

/** Metamod (any Metamod-based admin plugin) or AMX Mod X (CS 1.6) management tab. */
export function PluginsPanel({ serverId, kind }: { serverId: number; kind: "meta" | "amxx" }) {
  const { t } = useT();
  const canOperate = useCan("servers.control");
  const canUnlock = useCan("console.full");
  const q = useQuery({ queryKey: ["plugins", serverId, kind], queryFn: () => api.plugins(serverId, kind) });
  const [output, setOutput] = useState<{ command: string; text: string } | null>(null);
  const [loadPath, setLoadPath] = useState("");

  const run = useMutation({
    mutationFn: (a: PluginAction) => api.pluginAction(serverId, kind, a),
    onSuccess: (r, a) => {
      if (!r.ok) toast.error(r.error ?? "RCON");
      setOutput({ command: r.command, text: r.ok ? r.output : (r.error ?? "") });
      if (["pause", "unpause", "unload", "load", "refresh"].includes(a.action)) void q.refetch();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const rows = q.data?.rows ?? [];
  const extra: { action: string; label: string }[] =
    kind === "meta"
      ? [
          { action: "version", label: t("plg.version_btn") },
          { action: "refresh", label: t("plg.metaRefresh") },
        ]
      : [
          { action: "version", label: t("plg.version_btn") },
          { action: "modules", label: t("plg.modules") },
          { action: "cvars", label: t("plg.cvars") },
          { action: "reloadadmins", label: t("plg.reloadAdmins") },
        ];

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{kind === "meta" ? t("plg.metaTitle") : t("plg.amxTitle")}</CardTitle>
            <div className="flex flex-wrap gap-1.5">
              {extra.map((x) => (
                <Button key={x.action} size="sm" variant="outline" disabled={!canOperate || run.isPending} onClick={() => run.mutate({ action: x.action })}>
                  {x.label}
                </Button>
              ))}
              <Button size="sm" variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
                <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> {t("plg.refresh")}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          {q.error && (
            <Alert variant="destructive">
              <AlertDescription>{(q.error as Error).message}</AlertDescription>
            </Alert>
          )}
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">{t("plg.index")}</TableHead>
                  <TableHead>{t("plg.name")}</TableHead>
                  <TableHead>{t("plg.version")}</TableHead>
                  {kind === "amxx" || rows.some((r) => r.author) ? <TableHead>{t("plg.author")}</TableHead> : null}
                  {rows.some((r) => r.file) && <TableHead>{t("plg.file")}</TableHead>}
                  <TableHead>{t("plg.status")}</TableHead>
                  <TableHead className="w-48" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center">
                      <Loader2 className="mx-auto size-4 animate-spin" />
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">
                      {t("plg.none")}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => {
                    const target = kind === "meta" ? String(r.index) : r.file;
                    const paused = r.status.startsWith("paus") || r.status === "stopped";
                    return (
                      <TableRow key={`${r.index}-${r.name}`}>
                        <TableCell className="font-mono text-xs">{r.index}</TableCell>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="font-mono text-xs">{r.version}</TableCell>
                        {kind === "amxx" || rows.some((x) => x.author) ? <TableCell className="text-sm text-muted-foreground">{r.author}</TableCell> : null}
                        {rows.some((x) => x.file) && <TableCell className="font-mono text-xs">{r.file}</TableCell>}
                        <TableCell>
                          <Badge variant={r.status === "running" ? "default" : "outline"}>{r.status || "?"}</Badge>
                        </TableCell>
                        <TableCell className="flex justify-end gap-1">
                          {target && (
                            <Button size="xs" variant="outline" disabled={!canOperate || run.isPending} onClick={() => run.mutate({ action: paused ? "unpause" : "pause", target })}>
                              {paused ? <Play /> : <Pause />} {paused ? t("plg.unpause") : t("plg.pause")}
                            </Button>
                          )}
                          {kind === "meta" && canUnlock && (
                            <Button size="xs" variant="ghost" disabled={run.isPending} onClick={() => confirm(t("plg.confirmUnload", { name: r.name })) && run.mutate({ action: "unload", target: String(r.index) })}>
                              <Trash2 /> {t("plg.unload")}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {kind === "meta" && canUnlock && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (loadPath) run.mutate({ action: "load", target: loadPath });
              }}
            >
              <Input className="max-w-md font-mono text-xs" value={loadPath} onChange={(e) => setLoadPath(e.target.value)} placeholder={t("plg.loadPlaceholder")} />
              <Button size="sm" variant="secondary" type="submit" disabled={!loadPath || run.isPending}>
                <Plus /> {t("plg.load")}
              </Button>
              <span className="text-xs text-muted-foreground">{t("plg.loadHint")}</span>
            </form>
          )}
        </CardContent>
      </Card>

      {kind === "amxx" && <AmxSayCard onSend={run.mutate} pending={run.isPending} canOperate={canOperate} />}

      {output && (
        <Card className="gap-2 py-3">
          <CardContent className="grid gap-1 px-4">
            <span className="text-xs text-muted-foreground">
              {t("plg.output")} · <span className="font-mono">{output.command}</span>
            </span>
            <pre className="max-h-72 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300">{output.text || "—"}</pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
