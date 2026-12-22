import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Megaphone, XCircle } from "lucide-react";
import type { CommandResult } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { GameBadge, StatusDot } from "@/components/shared/server-bits";
import { api } from "@/lib/api";
import { useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

const PRESETS = ['say "Match starts in 5 minutes"', "mp_restartgame 1", "bot_kick", "status"];

export function BroadcastPage() {
  const { data: servers = [] } = useServers();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [command, setCommand] = useState("");
  const [results, setResults] = useState<CommandResult[]>([]);
  const { t, tp } = useT();

  const groups = useMemo(() => [...new Set(servers.map((s) => s.group || t("common.servers")))], [servers, t]);
  const byId = new Map(servers.map((s) => [s.id, s]));

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const run = useMutation({
    mutationFn: () => api.broadcast([...selected], command.trim()),
    onSuccess: (r) => {
      setResults(r.results);
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(tp("broadcast.failed", failed, { total: r.results.length }));
      else toast.success(tp("broadcast.sent", r.results.length));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto grid max-w-5xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.broadcast")}</h1>
        <p className="text-sm text-muted-foreground">{t("broadcast.subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("broadcast.targets")}</CardTitle>
          <CardDescription>
            {tp("broadcast.selected", selected.size, { total: servers.length })}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelected(new Set(servers.map((s) => s.id)))}>
              {t("common.all")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setSelected(new Set(servers.filter((s) => s.status?.online).map((s) => s.id)))}>
              {t("dashboard.online")}
            </Button>
            {groups.map((g) => (
              <Button key={g} variant="outline" size="sm" onClick={() => setSelected(new Set(servers.filter((s) => (s.group || t("common.servers")) === g).map((s) => s.id)))}>
                {g}
              </Button>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              {t("common.none")}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {servers.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-muted/50 has-[[data-state=checked]]:border-primary">
                <Checkbox checked={selected.has(s.id)} onCheckedChange={() => toggle(s.id)} />
                <StatusDot status={s.status} />
                <span className="flex-1 truncate text-sm">{s.name}</span>
                <GameBadge game={s.game} />
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("broadcast.command")}</CardTitle>
          <CardDescription>{t("broadcast.commandHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (selected.size && command.trim()) run.mutate();
            }}
          >
            <Input className="font-mono" value={command} onChange={(e) => setCommand(e.target.value)} placeholder='say "GL HF"' />
            <Button type="submit" disabled={!selected.size || !command.trim() || run.isPending}>
              {run.isPending ? <Loader2 className="animate-spin" /> : <Megaphone />}
              {t("broadcast.sendTo", { n: selected.size })}
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <Button key={p} variant="secondary" size="xs" className="font-mono" onClick={() => setCommand(p)}>
                {p}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {results.length > 0 && (
        <div className="grid gap-2">
          {results.map((r) => (
            <Card key={r.serverId} className="gap-2 py-3">
              <CardContent className="grid gap-1 px-4">
                <div className="flex items-center gap-2 text-sm">
                  {r.ok ? <CheckCircle2 className="size-4 text-emerald-500" /> : <XCircle className="size-4 text-red-500" />}
                  <span className="font-medium">{byId.get(r.serverId)?.name ?? r.serverId}</span>
                  <span className="text-xs text-muted-foreground">{r.durationMs} ms</span>
                </div>
                {(r.output || r.error) && (
                  <pre className="max-h-40 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap">{r.ok ? r.output : r.error}</pre>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
