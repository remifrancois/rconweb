import { GAMES, TOURNAMENT_GAME_IDS, gamesByFamily, type BestOf, type GameId, type TournamentFormat } from "@rcon/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { type TournamentInput } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { FORMAT_LABEL, type SetDraft, type SetOption } from "@/features/tournaments/tournament-form-utils";

export function TournamentFormatFields({ f, setF, opt, locked }: { f: TournamentInput; setF: SetDraft; opt: SetOption; locked: boolean }) {
  const { t: tr, tx } = useT();
  const caps = GAMES[f.game].caps;
  const poolChoices = [...new Set([...GAMES[f.game].maps, ...f.options.mapPool])];
  /** A new game brings its own map pool and drops the Counter-Strike-only options. */
  const changeGame = (g: GameId) => {
    const m = GAMES[g];
    setF({
      ...f,
      game: g,
      options: { ...f.options, mapPool: m.caps.maps ? m.maps.slice(0, Math.max(7, f.options.bestOf * 2 + 1)) : [] },
      settings: m.caps.tournamentLaunch ? { ...f.settings, knife: g === "cs2" && f.settings.knife } : { ...f.settings, knife: false, record: false, autoAdvance: false, serverIds: [], password: "" },
    });
  };
  return (
    <>
      <div className="grid grid-cols-[1fr_12rem] gap-3">
        <div className="grid gap-2">
          <Label htmlFor="tname">{tr("servers.name")}</Label>
          <Input id="tname" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} placeholder="LAN Cup 2026" />
        </div>
        <div className="grid gap-2">
          <Label>{tr("servers.game")}</Label>
          <Select value={f.game} disabled={locked} onValueChange={(v) => changeGame(v as GameId)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {gamesByFamily(TOURNAMENT_GAME_IDS).map((fam) => (
                <SelectGroup key={fam.family}>
                  <SelectLabel>{tx(`family.${fam.family}`, fam.label)}</SelectLabel>
                  {fam.games.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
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

      {!caps.tournamentLaunch && <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">{tr("tournaments.manualGame")}</p>}
      {caps.maps ? (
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
      ) : (
        <p className="text-xs text-muted-foreground">{tr("tournaments.noMaps")}</p>
      )}
    </>
  );
}

