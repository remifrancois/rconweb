import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, Gamepad2, Loader2, Map as MapIcon, Play, Puzzle, Settings2, Swords, Users } from "lucide-react";
import { ADMIN_PLUGIN_CATEGORIES, GAMES, actionAvailable, paramOptions, type ActionCategory, type AdminPlugin, type CommandResult, type GameId, type QuickAction } from "@rcon/shared";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { QuickSettings } from "@/features/servers/tabs/quick-settings";
import { useCan, useMeta } from "@/lib/hooks";
import { useT, type TKey } from "@/lib/i18n";
import { actionDescription, actionLabel, optionLabel, paramLabel } from "@/lib/i18n-data";

const CATEGORIES: { id: ActionCategory; label: TKey; icon: typeof Bot }[] = [
  { id: "match", label: "actions.cat.match", icon: Swords },
  { id: "bots", label: "actions.cat.bots", icon: Bot },
  { id: "mode", label: "actions.cat.mode", icon: Gamepad2 },
  { id: "map", label: "actions.cat.map", icon: MapIcon },
  { id: "server", label: "actions.cat.server", icon: Settings2 },
  { id: "players", label: "actions.cat.players", icon: Users },
  { id: "plugins", label: "actions.cat.plugins", icon: Puzzle },
];

export function ActionsPanel({ serverId, game, plugin }: { serverId: number; game: GameId; plugin: AdminPlugin }) {
  const { data: meta } = useMeta();
  // AMX Mod X / SourceMod admin commands live on their own tab.
  const actions = (meta?.quickActions ?? []).filter((a) => actionAvailable(a, game, plugin) && !ADMIN_PLUGIN_CATEGORIES.includes(a.category));
  const { t } = useT();

  return (
    <div className="grid gap-6">
      {GAMES[game].caps.quickSettings && <QuickSettings serverId={serverId} game={game} />}
      {CATEGORIES.map((cat) => {
        const list = actions.filter((a) => a.category === cat.id);
        if (!list.length) return null;
        return (
          <section key={cat.id} className="grid gap-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <cat.icon className="size-4" /> {t(cat.label)}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((a) => (
                <ActionCard key={a.id} action={a} serverId={serverId} game={game} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function ActionCard({
  action,
  serverId,
  game,
  onResult,
}: {
  action: QuickAction;
  serverId: number;
  game: GameId;
  /** Called with the RCON results, e.g. to show the command output. */
  onResult?: (label: string, results: CommandResult[]) => void;
}) {
  const canUnlock = useCan("console.full");
  const canOperate = useCan("servers.control");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((action.params ?? []).map((p) => [p.name, p.default !== undefined ? String(p.default) : ""])),
  );
  const [confirm, setConfirm] = useState(false);
  const { t, tx } = useT();
  const label = actionLabel(tx, action);
  const description = actionDescription(tx, action);

  const run = useMutation({
    mutationFn: () => {
      const params: Record<string, unknown> = {};
      for (const p of action.params ?? []) params[p.name] = p.type === "int" && values[p.name] !== "" ? Number(values[p.name]) : values[p.name];
      return api.action(serverId, action.id, params);
    },
    onSuccess: (r) => {
      onResult?.(label, r.results);
      if (r.ok) toast.success(label, { description: r.results.map((x) => x.command).join(" · ") });
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const allowed = action.danger ? canUnlock : canOperate;
  const trigger = () => (action.danger ? setConfirm(true) : run.mutate());

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">{label}</CardTitle>
        <CardDescription className="text-xs">{description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        {action.params?.map((p) => (
          <div key={p.name} className="grid gap-1.5">
            <Label className="text-xs">{paramLabel(tx, action.id, p)}</Label>
            {p.type === "select" ? (
              <Select value={values[p.name] || "__empty"} onValueChange={(v) => setValues((s) => ({ ...s, [p.name]: v === "__empty" ? "" : v }))}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paramOptions(p, game).map((o) => (
                    <SelectItem key={o.value || "__empty"} value={o.value || "__empty"}>
                      {optionLabel(tx, action.id, p.name, o)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                className="h-8"
                type={p.type === "int" ? "number" : "text"}
                min={p.min}
                max={p.max}
                list={p.type === "map" && p.name === "map" ? `maps-${game}` : undefined}
                placeholder={p.placeholder}
                value={values[p.name] ?? ""}
                onChange={(e) => setValues((s) => ({ ...s, [p.name]: e.target.value }))}
              />
            )}
          </div>
        ))}
        {GAMES[game].caps.maps && (
          <datalist id={`maps-${game}`}>
            {GAMES[game].maps.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        )}
        <Button size="sm" variant={action.danger ? "destructive" : "secondary"} disabled={!allowed || run.isPending} onClick={trigger}>
          {run.isPending ? <Loader2 className="animate-spin" /> : <Play />}
          {t("actions.run")}
        </Button>
      </CardContent>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("actions.confirmTitle", { label })}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run.mutate()}>
              {label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
