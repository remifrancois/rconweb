import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { BUILTIN_PRESETS, GAMES, GAME_IDS, type BestOf, type GameId, type TournamentFormat, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ServerPicker } from "@/components/shared/server-picker";
import { api, type TournamentInput } from "@/lib/api";
import { useT, type TKey } from "@/lib/i18n";
import { presetName } from "@/lib/i18n-data";

export const FORMAT_LABEL: Record<TournamentFormat, TKey> = {
  "single-elim": "tournaments.format.singleElim",
  "double-elim": "tournaments.format.doubleElim",
  "round-robin": "tournaments.format.roundRobin",
  swiss: "tournaments.format.swiss",
};

const blank = (): TournamentInput => ({
  name: "",
  game: "cs2",
  format: "single-elim",
  teams: [],
  options: { bestOf: 1, mapPool: ["de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_dust2", "de_train"], thirdPlace: false, grandFinalReset: true, groups: 1 },
  settings: { presetId: "5v5", knife: true, serverIds: [], password: "", record: false, autoAdvance: true, playersPerTeam: 5 },
  lanEventId: null,
});

export function TournamentFormDialog({ tournament, trigger, onSaved }: { tournament?: TournamentRecord; trigger: ReactNode; onSaved?: (t: TournamentRecord) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<TournamentInput>(blank);
  const presets = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const lans = useQuery({ queryKey: ["lan-events"], queryFn: api.lanEvents });
  const locked = !!tournament && tournament.status !== "draft";
  const { t: tr, tx } = useT();

  useEffect(() => {
    if (open) setF(tournament ? { name: tournament.name, game: tournament.game, format: tournament.format, teams: tournament.teams, options: tournament.options, settings: tournament.settings, lanEventId: tournament.lanEventId } : blank());
  }, [open, tournament]);

  const save = useMutation({
    mutationFn: () => (tournament ? api.updateTournament(tournament.id, f) : api.createTournament(f)),
    onSuccess: (t) => {
      toast.success(tr("tournaments.saved"));
      void qc.invalidateQueries({ queryKey: ["tournaments"] });
      void qc.invalidateQueries({ queryKey: ["tournament", t.id] });
      setOpen(false);
      onSaved?.(t);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const opt = <K extends keyof TournamentInput["options"]>(k: K, v: TournamentInput["options"][K]) => setF((x) => ({ ...x, options: { ...x.options, [k]: v } }));
  const set = <K extends keyof TournamentInput["settings"]>(k: K, v: TournamentInput["settings"][K]) => setF((x) => ({ ...x, settings: { ...x.settings, [k]: v } }));
  const matchPresets = BUILTIN_PRESETS.filter((p) => p.kind === "match" && p.lines[f.game]);
  const saved = (presets.data?.saved ?? []).filter((p) => p.game === f.game);
  const poolChoices = [...new Set([...GAMES[f.game].maps, ...f.options.mapPool])];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{tournament ? tr("tournaments.settings") : tr("tournaments.new")}</DialogTitle>
            <DialogDescription>{locked ? tr("tournaments.locked") : tr("tournaments.addTeamsNext")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[1fr_12rem] gap-3">
            <div className="grid gap-2">
              <Label htmlFor="tname">{tr("servers.name")}</Label>
              <Input id="tname" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} placeholder="LAN Cup 2026" />
            </div>
            <div className="grid gap-2">
              <Label>{tr("servers.game")}</Label>
              <Select value={f.game} disabled={locked} onValueChange={(v) => setF({ ...f, game: v as GameId, settings: { ...f.settings, knife: v === "cs2" && f.settings.knife } })}>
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
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label>{tr("match.format")}</Label>
              <Select value={f.format} disabled={locked} onValueChange={(v) => setF({ ...f, format: v as TournamentFormat })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(FORMAT_LABEL) as TournamentFormat[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {tr(FORMAT_LABEL[k])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>{tr("tournaments.series")}</Label>
              <Select value={String(f.options.bestOf)} disabled={locked} onValueChange={(v) => opt("bestOf", Number(v) as BestOf)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 3, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      BO{n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(f.format === "single-elim" || f.format === "double-elim") && (
              <div className="grid gap-2">
                <Label>{tr("tournaments.finals")}</Label>
                <Select value={String(f.options.finalBestOf ?? f.options.bestOf)} disabled={locked} onValueChange={(v) => opt("finalBestOf", Number(v) as BestOf)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 3, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        BO{n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {f.format === "round-robin" && (
              <div className="grid gap-2">
                <Label htmlFor="groups">{tr("tournaments.groups")}</Label>
                <Input id="groups" type="number" min={1} max={16} disabled={locked} value={f.options.groups ?? 1} onChange={(e) => opt("groups", Number(e.target.value))} />
              </div>
            )}
            {f.format === "swiss" && (
              <div className="grid gap-2">
                <Label htmlFor="rounds">{tr("tournaments.rounds")}</Label>
                <Input id="rounds" type="number" min={1} max={12} disabled={locked} placeholder={tr("tournaments.auto")} value={f.options.swissRounds ?? ""} onChange={(e) => opt("swissRounds", e.target.value ? Number(e.target.value) : undefined)} />
              </div>
            )}
          </div>
          {f.format === "single-elim" && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={!!f.options.thirdPlace} disabled={locked} onCheckedChange={(v) => opt("thirdPlace", v)} /> {tr("bracketLabel.thirdPlace")}
            </label>
          )}
          {f.format === "double-elim" && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.options.grandFinalReset !== false} disabled={locked} onCheckedChange={(v) => opt("grandFinalReset", v)} /> {tr("tournaments.grandFinalReset")}
            </label>
          )}

          <div className="grid gap-2">
            <Label>{tr("tournaments.mapPool", { n: f.options.mapPool.length })}</Label>
            <div className="flex flex-wrap gap-1.5">
              {poolChoices.map((m) => {
                const on = f.options.mapPool.includes(m);
                return (
                  <label key={m} className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs has-[[data-state=checked]]:border-primary">
                    <Checkbox checked={on} disabled={locked} onCheckedChange={() => opt("mapPool", on ? f.options.mapPool.filter((x) => x !== m) : [...f.options.mapPool, m])} />
                    {m}
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{tr("tournaments.mapPoolHelp")}</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 grid gap-2">
              <Label>{tr("tournaments.config")}</Label>
              <Select value={f.settings.presetId} onValueChange={(v) => set("presetId", v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {matchPresets.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {presetName(tx, p)}
                    </SelectItem>
                  ))}
                  {saved.map((p) => (
                    <SelectItem key={p.id} value={`db:${p.id}`}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ppt">{tr("tournaments.playersPerTeam")}</Label>
              <Input id="ppt" type="number" min={1} max={10} value={f.settings.playersPerTeam} onChange={(e) => set("playersPerTeam", Number(e.target.value))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="tpw">{tr("tournaments.serverPassword")}</Label>
              <Input id="tpw" value={f.settings.password} onChange={(e) => set("password", e.target.value)} maxLength={64} placeholder={tr("tournaments.passwordNone")} />
            </div>
            <div className="grid gap-2">
              <Label>{tr("tournaments.lanEvent")}</Label>
              <Select value={f.lanEventId ? String(f.lanEventId) : "none"} onValueChange={(v) => setF({ ...f, lanEventId: v === "none" ? null : Number(v) })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr("common.none")}</SelectItem>
                  {lans.data?.map((e) => (
                    <SelectItem key={e.id} value={String(e.id)}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.settings.knife && f.game === "cs2"} disabled={f.game !== "cs2"} onCheckedChange={(v) => set("knife", v)} /> {tr("tournaments.knife")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.settings.record && f.game !== "cs16"} disabled={f.game === "cs16"} onCheckedChange={(v) => set("record", v)} /> {tr("tournaments.record")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.settings.autoAdvance} onCheckedChange={(v) => set("autoAdvance", v)} /> {tr("tournaments.autoAdvance")}
            </label>
          </div>
          <div className="grid gap-2">
            <Label>{tr("tournaments.serverPool")}</Label>
            <ServerPicker value={f.settings.serverIds} onChange={(ids) => set("serverIds", ids)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {tournament ? tr("common.save") : tr("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
