import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, Gamepad2, Loader2, Map as MapIcon, Play, Puzzle, Settings2, Swords } from "lucide-react";
import { GAMES, actionAvailable, type ActionCategory, type AdminPlugin, type GameId, type QuickAction } from "@rcon/shared";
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
import { useCan, useMeta } from "@/lib/hooks";

const CATEGORIES: { id: ActionCategory; label: string; icon: typeof Bot }[] = [
  { id: "match", label: "Match", icon: Swords },
  { id: "bots", label: "Bots", icon: Bot },
  { id: "mode", label: "Game mode", icon: Gamepad2 },
  { id: "map", label: "Map", icon: MapIcon },
  { id: "server", label: "Server", icon: Settings2 },
  { id: "plugins", label: "Plugins", icon: Puzzle },
];

export function ActionsPanel({ serverId, game, plugin }: { serverId: number; game: GameId; plugin: AdminPlugin }) {
  const { data: meta } = useMeta();
  const actions = (meta?.quickActions ?? []).filter((a) => actionAvailable(a, game, plugin));

  return (
    <div className="grid gap-6">
      {CATEGORIES.map((cat) => {
        const list = actions.filter((a) => a.category === cat.id);
        if (!list.length) return null;
        return (
          <section key={cat.id} className="grid gap-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <cat.icon className="size-4" /> {cat.label}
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

function ActionCard({ action, serverId, game }: { action: QuickAction; serverId: number; game: GameId }) {
  const isAdmin = useCan("admin");
  const canOperate = useCan("operator");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((action.params ?? []).map((p) => [p.name, p.default !== undefined ? String(p.default) : ""])),
  );
  const [confirm, setConfirm] = useState(false);

  const run = useMutation({
    mutationFn: () => {
      const params: Record<string, unknown> = {};
      for (const p of action.params ?? []) params[p.name] = p.type === "int" ? Number(values[p.name]) : values[p.name];
      return api.action(serverId, action.id, params);
    },
    onSuccess: (r) => {
      if (r.ok) toast.success(action.label, { description: r.results.map((x) => x.command).join(" · ") });
      else toast.error(r.results.find((x) => !x.ok)?.error ?? "Failed");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const allowed = action.danger ? isAdmin : canOperate;
  const trigger = () => (action.danger ? setConfirm(true) : run.mutate());

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">{action.label}</CardTitle>
        <CardDescription className="text-xs">{action.description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        {action.params?.map((p) => (
          <div key={p.name} className="grid gap-1.5">
            <Label className="text-xs">{p.label}</Label>
            {p.type === "select" ? (
              <Select value={values[p.name] || "__empty"} onValueChange={(v) => setValues((s) => ({ ...s, [p.name]: v === "__empty" ? "" : v }))}>
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {p.options!.map((o) => (
                    <SelectItem key={o.value || "__empty"} value={o.value || "__empty"}>
                      {o.label}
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
        <datalist id={`maps-${game}`}>
          {GAMES[game].maps.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <Button size="sm" variant={action.danger ? "destructive" : "secondary"} disabled={!allowed || run.isPending} onClick={trigger}>
          {run.isPending ? <Loader2 className="animate-spin" /> : <Play />}
          Run
        </Button>
      </CardContent>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{action.label}?</AlertDialogTitle>
            <AlertDialogDescription>{action.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run.mutate()}>
              {action.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
