import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { GAMES, GAME_IDS, presetCommands, type GameId, type PresetRecord } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { GameBadge } from "@/components/server-bits";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";

type Draft = { name: string; description: string; game: GameId; body: string };

export function PresetsPage() {
  const isAdmin = useCan("admin");
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const del = useMutation({
    mutationFn: (id: number) => api.deletePreset(id),
    onSuccess: () => {
      toast.success("Preset deleted");
      void qc.invalidateQueries({ queryKey: ["presets"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto grid max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Config presets</h1>
          <p className="text-sm text-muted-foreground">Match formats and cfg bundles, applied line by line over RCON. Copy a built-in one to tune it.</p>
        </div>
        {isAdmin && (
          <PresetDialog
            trigger={
              <Button>
                <Plus /> New preset
              </Button>
            }
          />
        )}
      </div>

      <section className="grid gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">My presets</h2>
        {(q.data?.saved ?? []).length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data?.saved.map((p) => (
            <Card key={p.id} className="gap-3 py-4">
              <CardHeader className="px-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="truncate text-sm">{p.name}</CardTitle>
                  <GameBadge game={p.game} />
                </div>
                <CardDescription className="text-xs">{p.description || `${presetCommands(p.body).length} commands`}</CardDescription>
              </CardHeader>
              {isAdmin && (
                <CardContent className="flex gap-2 px-4">
                  <PresetDialog
                    preset={p}
                    trigger={
                      <Button variant="outline" size="sm">
                        <Pencil /> Edit
                      </Button>
                    }
                  />
                  <Button variant="ghost" size="sm" onClick={() => del.mutate(p.id)}>
                    <Trash2 /> Delete
                  </Button>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Built-in</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data?.builtin.map((p) => (
            <Card key={p.id} className="gap-3 py-4">
              <CardHeader className="px-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{p.name}</CardTitle>
                  <Badge variant="secondary" className="capitalize">
                    {p.kind}
                  </Badge>
                </div>
                <CardDescription className="text-xs">{p.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5 px-4">
                {GAME_IDS.filter((g) => p.lines[g]).map((g) =>
                  isAdmin ? (
                    <PresetDialog
                      key={g}
                      initial={{ name: `${p.name} (${GAMES[g].short})`, description: p.description, game: g, body: p.lines[g]!.join("\n") }}
                      trigger={
                        <Button variant="outline" size="xs">
                          <Copy /> {GAMES[g].short}
                        </Button>
                      }
                    />
                  ) : (
                    <GameBadge key={g} game={g} />
                  ),
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

function PresetDialog({ preset, initial, trigger }: { preset?: PresetRecord; initial?: Draft; trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>({ name: "", description: "", game: "cs2", body: "" });

  useEffect(() => {
    if (open) setD(preset ? { name: preset.name, description: preset.description, game: preset.game, body: preset.body } : (initial ?? { name: "", description: "", game: "cs2", body: "" }));
  }, [open, preset, initial]);

  const save = useMutation({
    mutationFn: () => (preset ? api.updatePreset(preset.id, d) : api.createPreset(d)),
    onSuccess: () => {
      toast.success("Preset saved");
      void qc.invalidateQueries({ queryKey: ["presets"] });
      setOpen(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{preset ? `Edit ${preset.name}` : "New preset"}</DialogTitle>
            <DialogDescription>One console command per line. Lines starting with // are comments.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[1fr_10rem] gap-3">
            <div className="grid gap-2">
              <Label htmlFor="pname">Name</Label>
              <Input id="pname" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} required maxLength={80} />
            </div>
            <div className="grid gap-2">
              <Label>Game</Label>
              <Select value={d.game} onValueChange={(v) => setD({ ...d, game: v as GameId })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GAME_IDS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {GAMES[g].name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pdesc">Description</Label>
            <Input id="pdesc" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} maxLength={300} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pbody">Commands ({presetCommands(d.body).length})</Label>
            <Textarea id="pbody" rows={16} className="font-mono text-xs" value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} spellCheck={false} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
