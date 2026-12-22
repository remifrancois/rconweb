import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { SCHEDULE_KINDS, type LanScheduleItem, type LanScheduleKind, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { lanApi, type ScheduleInput } from "@/lib/api-lan";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";
import { fromLocalInput, onError, toLocalInput, useRefresh } from "./hooks";

const NONE = "none";

export function ScheduleForm({ eventId, item, tournaments, onDone }: { eventId: number; item: LanScheduleItem | null; tournaments: TournamentRecord[]; onDone: () => void }) {
  const { t, tx } = useT();
  const refresh = useRefresh(eventId);
  const [d, setD] = useState<ScheduleInput>(
    item ?? { at: new Date(Math.ceil(Date.now() / 900_000) * 900_000).toISOString(), title: "", kind: "custom", description: "", tournamentId: null, matchId: null, announceMin: null },
  );
  const save = useMutation({
    mutationFn: () => (item ? lanApi.updateScheduleItem(item.id, d) : lanApi.addScheduleItem(eventId, d)),
    onSuccess: () => {
      refresh("lan-schedule", "lan-screen");
      onDone();
    },
    onError,
  });
  const linked = tournaments.find((x) => x.id === d.tournamentId);
  const matches = (linked?.data?.matches ?? []).filter((m) => !m.bye);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const pickMatch = (id: string) => {
    const m = matches.find((x) => x.id === id);
    setD({ ...d, matchId: id === NONE ? null : id, title: d.title || (m && linked ? `${linked.name} · ${matchLabel(tx, m.label)}` : d.title) });
  };
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border p-3 md:grid-cols-4">
      <div className="grid gap-1.5">
        <Label htmlFor="sat">{t("lanx.schedule.time")}</Label>
        <Input id="sat" type="datetime-local" required value={toLocalInput(d.at)} onChange={(e) => setD({ ...d, at: fromLocalInput(e.target.value) ?? d.at })} />
      </div>
      <div className="grid gap-1.5 md:col-span-2">
        <Label htmlFor="stitle">{t("lanx.schedule.title")}</Label>
        <Input id="stitle" required maxLength={80} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label>{t("lanx.schedule.kind")}</Label>
        <Select value={d.kind} onValueChange={(v) => setD({ ...d, kind: v as LanScheduleKind })}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SCHEDULE_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {t(`lanx.kind.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5 md:col-span-2">
        <Label htmlFor="sdesc">{t("lanx.schedule.description")}</Label>
        <Input id="sdesc" maxLength={500} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="sann">{t("lanx.schedule.announce")}</Label>
        <Input id="sann" type="number" min={0} max={1440} placeholder={t("lanx.schedule.noReminder")} value={d.announceMin ?? ""} onChange={(e) => setD({ ...d, announceMin: e.target.value === "" ? null : Number(e.target.value) })} />
      </div>
      <div className="grid gap-1.5">
        <Label>{t("lanx.schedule.tournament")}</Label>
        <Select value={d.tournamentId ? String(d.tournamentId) : NONE} onValueChange={(v) => setD({ ...d, tournamentId: v === NONE ? null : Number(v), matchId: null })}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>—</SelectItem>
            {tournaments.map((x) => (
              <SelectItem key={x.id} value={String(x.id)}>
                {x.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {linked && matches.length > 0 && (
        <div className="grid gap-1.5 md:col-span-2">
          <Label>{t("lanx.schedule.match")}</Label>
          <Select value={d.matchId ?? NONE} onValueChange={pickMatch}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>—</SelectItem>
              {matches.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {matchLabel(tx, m.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex items-end gap-2 md:col-span-4">
        <Button type="submit" disabled={save.isPending}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
