import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MapPin, Megaphone, MonitorPlay, Pencil, Plus, Radio, RotateCcw, SlidersHorizontal, Trash2, Upload, UserCheck } from "lucide-react";
import { BUILTIN_PRESETS, type LanEvent } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { GameBadge, PingText, StatusDot } from "@/components/shared/server-bits";
import { ServerPicker } from "@/components/shared/server-picker";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { presetName } from "@/lib/i18n-data";

type Draft = Omit<LanEvent, "id" | "createdAt">;
const toLocal = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function LanListPage() {
  const isAdmin = useCan("admin");
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["lan-events"], queryFn: api.lanEvents });
  const { t, tp, formatDate } = useT();
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.lan")}</h1>
          <p className="text-sm text-muted-foreground">{t("lan.subtitle")}</p>
        </div>
        {isAdmin && (
          <LanDialog
            onSaved={(e) => navigate(`/lan/${e.id}`)}
            trigger={
              <Button>
                <Plus /> {t("lan.new")}
              </Button>
            }
          />
        )}
      </div>
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">{t("lan.empty")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {q.data?.map((e) => (
          <Link key={e.id} to={`/lan/${e.id}`}>
            <Card className="h-full transition-colors hover:border-primary/50">
              <CardHeader>
                <CardTitle className="text-base">{e.name}</CardTitle>
                <CardDescription className="flex items-center gap-1.5">
                  {e.venue && (
                    <>
                      <MapPin className="size-3.5" /> {e.venue} ·{" "}
                    </>
                  )}
                  {e.startsAt ? formatDate(e.startsAt) : t("lan.noDate")} · {tp("lan.serverCount", e.serverIds.length)}
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

function LanDialog({ event, trigger, onSaved }: { event?: LanEvent; trigger: ReactNode; onSaved?: (e: LanEvent) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>({ name: "", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [] });
  const { t } = useT();
  useEffect(() => {
    if (open) setD(event ? { name: event.name, venue: event.venue, startsAt: event.startsAt, endsAt: event.endsAt, notes: event.notes, serverIds: event.serverIds } : { name: "", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [] });
  }, [open, event]);
  const save = useMutation({
    mutationFn: () => (event ? api.updateLan(event.id, d) : api.createLan(d)),
    onSuccess: (e) => {
      void qc.invalidateQueries({ queryKey: ["lan-events"] });
      qc.setQueryData(["lan", e.id], e);
      setOpen(false);
      onSaved?.(e);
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
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{event ? t("lan.edit") : t("lan.newTitle")}</DialogTitle>
            <DialogDescription>{t("lan.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="lname">{t("servers.name")}</Label>
              <Input id="lname" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} required maxLength={80} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lvenue">{t("lan.venue")}</Label>
              <Input id="lvenue" value={d.venue} onChange={(e) => setD({ ...d, venue: e.target.value })} maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lstart">{t("lan.starts")}</Label>
              <Input id="lstart" type="datetime-local" value={toLocal(d.startsAt)} onChange={(e) => setD({ ...d, startsAt: fromLocal(e.target.value) })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lend">{t("lan.ends")}</Label>
              <Input id="lend" type="datetime-local" value={toLocal(d.endsAt)} onChange={(e) => setD({ ...d, endsAt: fromLocal(e.target.value) })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{t("common.servers")}</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lnotes">{t("servers.notes")}</Label>
            <Textarea id="lnotes" rows={3} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LanEventPage() {
  const id = Number(useParams().id);
  const isAdmin = useCan("admin");
  const canOperate = useCan("operator");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const ev = useQuery({ queryKey: ["lan", id], queryFn: () => api.lanEvent(id) });
  const players = useQuery({ queryKey: ["lan-players", id], queryFn: () => api.lanPlayers(id) });
  const tournaments = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });
  const { data: servers = [] } = useServers();
  const [cmd, setCmd] = useState("");
  const [preset, setPreset] = useState("practice");
  const [csv, setCsv] = useState("");
  const [filter, setFilter] = useState("");
  const err = (e: unknown) => toast.error((e as Error).message);
  const { t: tr, tp, tx, formatDateTime } = useT();

  const bulk = useMutation({
    mutationFn: (b: Parameters<typeof api.lanBulk>[1]) => api.lanBulk(id, b),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(tr("lan.bulkPartial", { ok: r.results.length - failed, failed }));
      else toast.success(tp("lan.bulkDone", r.results.length));
    },
    onError: err,
  });
  const refreshPlayers = () => void qc.invalidateQueries({ queryKey: ["lan-players", id] });
  const checkIn = useMutation({ mutationFn: (p: { id: number; on: boolean }) => api.checkIn(p.id, p.on), onSuccess: refreshPlayers, onError: err });
  const removePlayer = useMutation({ mutationFn: (pid: number) => api.deleteLanPlayer(pid), onSuccess: refreshPlayers, onError: err });
  const importCsv = useMutation({
    mutationFn: () => {
      const rows = csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^name[,;]/i.test(l))
        .map((l) => {
          const [name = "", steamId = "", team = "", seat = ""] = l.split(/[,;\t]/).map((x) => x.trim());
          return { name: name.slice(0, 32), steamId: steamId || null, team: team.slice(0, 32), seat: seat.slice(0, 16) };
        })
        .filter((p) => p.name);
      return api.addLanPlayers(id, rows);
    },
    onSuccess: (r) => {
      toast.success(tp("lan.playersAdded", r.added));
      setCsv("");
      refreshPlayers();
    },
    onError: err,
  });
  const del = useMutation({ mutationFn: () => api.deleteLan(id), onSuccess: () => navigate("/lan"), onError: err });

  const e = ev.data;
  if (!e) return null;
  const evServers = servers.filter((s) => e.serverIds.includes(s.id));
  const list = (players.data ?? []).filter((p) => !filter || `${p.name} ${p.team} ${p.seat} ${p.steamId ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const checked = (players.data ?? []).filter((p) => p.checkedInAt).length;

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{e.name}</h1>
          <p className="text-sm text-muted-foreground">
            {e.venue && `${e.venue} · `}
            {e.startsAt ? formatDateTime(e.startsAt) : tr("lan.noDate")}
            {e.endsAt && ` → ${formatDateTime(e.endsAt)}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to={`/wall/${e.id}`} target="_blank">
              <MonitorPlay /> {tr("lan.wallView")}
            </Link>
          </Button>
          {isAdmin && (
            <>
              <LanDialog
                event={e}
                trigger={
                  <Button variant="outline">
                    <Pencil /> {tr("common.edit")}
                  </Button>
                }
              />
              <Button variant="ghost" size="icon" aria-label={tr("lan.delete")} onClick={() => confirm(tr("tournament.deleteConfirm", { name: e.name })) && del.mutate()}>
                <Trash2 />
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{tr("lan.servers", { n: evServers.length })}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {evServers.map((s) => (
              <Link key={s.id} to={`/servers/${s.id}`} className="flex items-center gap-2 rounded-lg border p-2.5 text-sm hover:border-primary/50">
                <StatusDot status={s.status} />
                <span className="flex-1 truncate font-medium">{s.name}</span>
                <span className="text-xs text-muted-foreground">{s.status?.info ? `${s.status.info.map} · ${s.status.info.players}/${s.status.info.maxPlayers}` : tr("lan.offline")}</span>
                <PingText ping={s.status?.ping} />
                <GameBadge game={s.game} />
              </Link>
            ))}
            {evServers.length === 0 && <p className="text-sm text-muted-foreground">{tr("lan.noServers")}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{tr("lan.bulkTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex gap-2">
              <Input value={cmd} onChange={(x) => setCmd(x.target.value)} placeholder={tr("lan.commandOrMessage")} className="font-mono" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={!canOperate || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "say", command: cmd })}>
                <Megaphone /> {tr("lan.say")}
              </Button>
              <Button size="sm" variant="secondary" disabled={!canOperate || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "command", command: cmd })}>
                {tr("lan.runCommand")}
              </Button>
              <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "restart" })}>
                <RotateCcw /> {tr("lan.restartGames")}
              </Button>
              <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "logs-on" })}>
                <Radio /> {tr("lan.logsOn")}
              </Button>
            </div>
            <div className="flex gap-2">
              <Select value={preset} onValueChange={setPreset}>
                <SelectTrigger className="flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BUILTIN_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {presetName(tx, p)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="h-8" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "preset", presetId: preset })}>
                <SlidersHorizontal /> {tr("lan.apply")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <UserCheck className="size-4" /> {tr("lan.playersCheckedIn", { n: checked, total: players.data?.length ?? 0 })}
            </span>
            <Input className="h-8 w-56" placeholder={tr("lan.search")} value={filter} onChange={(x) => setFilter(x.target.value)} />
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">{tr("lan.in")}</TableHead>
                  <TableHead>{tr("servers.name")}</TableHead>
                  <TableHead>{tr("bracket.team")}</TableHead>
                  <TableHead>{tr("lan.seat")}</TableHead>
                  <TableHead>SteamID</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Checkbox checked={!!p.checkedInAt} disabled={!canOperate} onCheckedChange={(v) => checkIn.mutate({ id: p.id, on: v === true })} aria-label={tr("lan.checkIn", { name: p.name })} />
                    </TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell>{p.team || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{p.seat || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{p.steamId ?? "—"}</TableCell>
                    <TableCell>
                      {canOperate && (
                        <Button size="icon-xs" variant="ghost" aria-label={tr("common.remove")} onClick={() => removePlayer.mutate(p.id)}>
                          <Trash2 />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {list.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                      {tr("lan.noPlayers")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {canOperate && (
            <div className="grid content-start gap-2">
              <Label>{tr("lan.importCsv")}</Label>
              <Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(x) => setCsv(x.target.value)} placeholder={"name,steamid,team,seat\nZywOo,STEAM_1:0:123,Vitality,A1"} />
              <Button size="sm" variant="secondary" disabled={!csv.trim() || importCsv.isPending} onClick={() => importCsv.mutate()}>
                <Upload /> {tr("lan.import")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{tr("nav.tournaments")}</CardTitle>
          <CardDescription>{tr("lan.linkTournament")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(tournaments.data ?? [])
            .filter((t) => t.lanEventId === id)
            .map((t) => (
              <Button key={t.id} variant="outline" size="sm" asChild>
                <Link to={`/tournaments/${t.id}`}>
                  {t.name} <Badge variant="secondary">{tr(`tournaments.status.${t.status}`)}</Badge>
                </Link>
              </Button>
            ))}
        </CardContent>
      </Card>
    </div>
  );
}
