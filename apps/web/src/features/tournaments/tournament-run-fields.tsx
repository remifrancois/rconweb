import { BUILTIN_PRESETS, GAMES } from "@rcon/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ServerPicker } from "@/components/shared/server-picker";
import { type TournamentInput } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { presetName } from "@/lib/i18n-data";
import { type SetDraft, type SetSetting } from "@/features/tournaments/tournament-form-utils";

export function TournamentRunFields({ f, setF, set, matchPresets, saved, lans }: {
  f: TournamentInput;
  setF: SetDraft;
  set: SetSetting;
  matchPresets: typeof BUILTIN_PRESETS;
  saved: { id: number; name: string }[];
  lans: { id: number; name: string }[] | undefined;
}) {
  const { t: tr, tx } = useT();
  const launch = GAMES[f.game].caps.tournamentLaunch;
  return (
    <>
      {launch && (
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
      )}
      <div className="grid grid-cols-2 gap-3">
        {launch ? (
        <div className="grid gap-2">
          <Label htmlFor="tpw">{tr("tournaments.serverPassword")}</Label>
          <Input id="tpw" value={f.settings.password} onChange={(e) => set("password", e.target.value)} maxLength={64} placeholder={tr("tournaments.passwordNone")} />
        </div>
        ) : (
          <div />
        )}
        <div className="grid gap-2">
          <Label>{tr("tournaments.lanEvent")}</Label>
          <Select value={f.lanEventId ? String(f.lanEventId) : "none"} onValueChange={(v) => setF({ ...f, lanEventId: v === "none" ? null : Number(v) })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{tr("common.none")}</SelectItem>
              {lans?.map((e) => (
                <SelectItem key={e.id} value={String(e.id)}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {launch && (
      <>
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
      </>
      )}
    </>
  );
}

