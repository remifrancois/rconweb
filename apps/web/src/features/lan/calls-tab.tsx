import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Megaphone } from "lucide-react";
import type { ServerView } from "@/lib/api";
import type { TournamentRecord } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { lanApi, type CallInput } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";
import { onError, useRefresh } from "./hooks";

const NONE = "none";
const EMPTY: CallInput = { tournamentId: null, matchId: null, team1: "", team2: "", text: "", serverId: null, seats: null, allServers: false, ttlMin: 10 };

export function CallsTab({ eventId, tournaments, servers, closed }: { eventId: number; tournaments: TournamentRecord[]; servers: ServerView[]; closed: boolean }) {
  const { t, tx, formatDateTime } = useT();
  const canCall = useCan("operator") && !closed;
  const refresh = useRefresh(eventId);
  const [d, setD] = useState<CallInput>(EMPTY);
  const q = useQuery({ queryKey: ["lan-calls", eventId], queryFn: () => lanApi.calls(eventId), refetchInterval: 15_000 });
  const send = useMutation({
    mutationFn: () => lanApi.call(eventId, d),
    onSuccess: (c) => {
      toast.success(t("lanx.calls.sent", { n: c.said.length }));
      setD(EMPTY);
      refresh("lan-calls", "lan-screen");
    },
    onError,
  });
  const ack = useMutation({ mutationFn: (id: number) => lanApi.ackCall(id), onSuccess: () => refresh("lan-calls", "lan-screen"), onError });

  // Matches that can be called: both teams known and not finished.
  const options = tournaments.flatMap((tr) =>
    (tr.data?.matches ?? [])
      .filter((m) => !m.bye && m.status !== "done" && m.slots.every((s) => s.teamId))
      .map((m) => {
        const name = (i: 0 | 1) => tr.teams.find((x) => x.id === m.slots[i].teamId)?.name ?? "?";
        return { key: `${tr.id}/${m.id}`, tournamentId: tr.id, matchId: m.id, label: `${tr.name} · ${matchLabel(tx, m.label)}: ${name(0)} vs ${name(1)}`, serverId: m.serverId ?? null };
      }),
  );
  const pick = (key: string) => {
    const o = options.find((x) => x.key === key);
    setD(o ? { ...EMPTY, tournamentId: o.tournamentId, matchId: o.matchId, serverId: o.serverId, allServers: d.allServers, ttlMin: d.ttlMin } : { ...EMPTY, ttlMin: d.ttlMin });
  };
  const fromMatch = d.matchId !== null;
  const valid = fromMatch || d.team1.trim() || d.team2.trim() || d.text.trim();

  return (
    <div className="grid gap-4">
      {canCall && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Megaphone className="size-4" /> {t("lanx.calls.title")}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="grid gap-1.5 md:col-span-2">
              <Label>{t("lanx.calls.fromMatch")}</Label>
              <Select value={d.matchId ? `${d.tournamentId}/${d.matchId}` : NONE} onValueChange={(v) => pick(v === NONE ? "" : v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("lanx.calls.freeText")}</SelectItem>
                  {options.map((o) => (
                    <SelectItem key={o.key} value={o.key}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!fromMatch && (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="ct1">{t("lanx.calls.team1")}</Label>
                  <Input id="ct1" maxLength={40} value={d.team1} onChange={(e) => setD({ ...d, team1: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ct2">{t("lanx.calls.team2")}</Label>
                  <Input id="ct2" maxLength={40} value={d.team2} onChange={(e) => setD({ ...d, team2: e.target.value })} />
                </div>
              </>
            )}
            <div className="grid gap-1.5">
              <Label>{t("lanx.calls.server")}</Label>
              <Select value={d.serverId ? String(d.serverId) : NONE} onValueChange={(v) => setD({ ...d, serverId: v === NONE ? null : Number(v) })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("lanx.calls.anyServer")}</SelectItem>
                  {servers.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cseats">{t("lanx.calls.seats")}</Label>
              <Input id="cseats" maxLength={60} placeholder={t("lanx.calls.seatsAuto")} value={d.seats ?? ""} onChange={(e) => setD({ ...d, seats: e.target.value || null })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ctext">{t("lanx.calls.text")}</Label>
              <Input id="ctext" maxLength={80} value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cttl">{t("lanx.calls.ttl")}</Label>
              <Input id="cttl" type="number" min={1} max={120} value={d.ttlMin} onChange={(e) => setD({ ...d, ttlMin: Math.max(1, Math.min(120, Number(e.target.value) || 10)) })} />
            </div>
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <Switch checked={d.allServers} onCheckedChange={(v) => setD({ ...d, allServers: v })} /> {t("lanx.calls.allServers")}
            </label>
            <div className="md:col-span-2 md:text-right">
              <Button disabled={!valid || send.isPending} onClick={() => send.mutate()}>
                <Megaphone /> {t("lanx.calls.call")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("lanx.calls.history")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y rounded-lg border">
            {(q.data ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="w-32 font-mono text-xs text-muted-foreground">{formatDateTime(c.createdAt, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                <span className="min-w-0 flex-1">
                  <strong>{[c.team1, c.team2].filter(Boolean).join(" vs ")}</strong> {c.text && `(${c.text})`}
                  {c.seats && <span className="block text-xs text-muted-foreground">{t("lanx.calls.seatsLabel", { seats: c.seats })}</span>}
                </span>
                {c.active ? <Badge>{t("lanx.calls.active")}</Badge> : <Badge variant="outline">{c.ackAt ? t("lanx.calls.acked") : t("lanx.calls.expired")}</Badge>}
                {c.active && canCall && (
                  <Button size="sm" variant="outline" onClick={() => ack.mutate(c.id)}>
                    <Check /> {t("lanx.calls.ack")}
                  </Button>
                )}
              </li>
            ))}
            {(q.data ?? []).length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t("lanx.calls.empty")}</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
