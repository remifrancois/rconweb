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
import { GameBadge, PingText, StatusDot } from "@/components/server-bits";
import { ServerPicker } from "@/components/server-picker";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";

type Draft = Omit<LanEvent, "id" | "createdAt">;
const toLocal = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function LanListPage() {
  const isAdmin = useCan("admin");
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["lan-events"], queryFn: api.lanEvents });
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">LAN events</h1>
          <p className="text-sm text-muted-foreground">Group servers, players and tournaments for one event. Check players in and put the wall view on the big screen.</p>
        </div>
        {isAdmin && (
          <LanDialog
            onSaved={(e) => navigate(`/lan/${e.id}`)}
            trigger={
              <Button>
                <Plus /> New event
              </Button>
            }
          />
        )}
      </div>
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No event yet.</p>}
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
                  {e.startsAt ? new Date(e.startsAt).toLocaleDateString() : "no date"} · {e.serverIds.length} servers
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
            <DialogTitle>{event ? "Edit event" : "New LAN event"}</DialogTitle>
            <DialogDescription>Pick the servers that belong to this event.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="lname">Name</Label>
              <Input id="lname" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} required maxLength={80} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lvenue">Venue</Label>
              <Input id="lvenue" value={d.venue} onChange={(e) => setD({ ...d, venue: e.target.value })} maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lstart">Starts</Label>
              <Input id="lstart" type="datetime-local" value={toLocal(d.startsAt)} onChange={(e) => setD({ ...d, startsAt: fromLocal(e.target.value) })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lend">Ends</Label>
              <Input id="lend" type="datetime-local" value={toLocal(d.endsAt)} onChange={(e) => setD({ ...d, endsAt: fromLocal(e.target.value) })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Servers</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lnotes">Notes</Label>
            <Textarea id="lnotes" rows={3} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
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

  const bulk = useMutation({
    mutationFn: (b: Parameters<typeof api.lanBulk>[1]) => api.lanBulk(id, b),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(`${r.results.length - failed} ok, ${failed} failed`);
      else toast.success(`Done on ${r.results.length} servers`);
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
      toast.success(`${r.added} players added`);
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
            {e.startsAt ? new Date(e.startsAt).toLocaleString() : "no date"}
            {e.endsAt && ` → ${new Date(e.endsAt).toLocaleString()}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to={`/wall/${e.id}`} target="_blank">
              <MonitorPlay /> Wall view
            </Link>
          </Button>
          {isAdmin && (
            <>
              <LanDialog
                event={e}
                trigger={
                  <Button variant="outline">
                    <Pencil /> Edit
                  </Button>
                }
              />
              <Button variant="ghost" size="icon" aria-label="Delete event" onClick={() => confirm(`Delete ${e.name}?`) && del.mutate()}>
                <Trash2 />
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Servers ({evServers.length})</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {evServers.map((s) => (
              <Link key={s.id} to={`/servers/${s.id}`} className="flex items-center gap-2 rounded-lg border p-2.5 text-sm hover:border-primary/50">
                <StatusDot status={s.status} />
                <span className="flex-1 truncate font-medium">{s.name}</span>
                <span className="text-xs text-muted-foreground">{s.status?.info ? `${s.status.info.map} · ${s.status.info.players}/${s.status.info.maxPlayers}` : "offline"}</span>
                <PingText ping={s.status?.ping} />
                <GameBadge game={s.game} />
              </Link>
            ))}
            {evServers.length === 0 && <p className="text-sm text-muted-foreground">Edit the event to add servers.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Bulk actions on all event servers</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex gap-2">
              <Input value={cmd} onChange={(x) => setCmd(x.target.value)} placeholder="Command or message" className="font-mono" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={!canOperate || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "say", command: cmd })}>
                <Megaphone /> Say
              </Button>
              <Button size="sm" variant="secondary" disabled={!canOperate || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "command", command: cmd })}>
                Run command
              </Button>
              <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "restart" })}>
                <RotateCcw /> Restart games
              </Button>
              <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "logs-on" })}>
                <Radio /> Live logs on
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
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="h-8" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "preset", presetId: preset })}>
                <SlidersHorizontal /> Apply
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <UserCheck className="size-4" /> Players · {checked}/{players.data?.length ?? 0} checked in
            </span>
            <Input className="h-8 w-56" placeholder="Search…" value={filter} onChange={(x) => setFilter(x.target.value)} />
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">In</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Seat</TableHead>
                  <TableHead>SteamID</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Checkbox checked={!!p.checkedInAt} disabled={!canOperate} onCheckedChange={(v) => checkIn.mutate({ id: p.id, on: v === true })} aria-label={`Check in ${p.name}`} />
                    </TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell>{p.team || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{p.seat || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{p.steamId ?? "—"}</TableCell>
                    <TableCell>
                      {canOperate && (
                        <Button size="icon-xs" variant="ghost" aria-label="Remove" onClick={() => removePlayer.mutate(p.id)}>
                          <Trash2 />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {list.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                      No players.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {canOperate && (
            <div className="grid content-start gap-2">
              <Label>Import players (CSV)</Label>
              <Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(x) => setCsv(x.target.value)} placeholder={"name,steamid,team,seat\nZywOo,STEAM_1:0:123,Vitality,A1"} />
              <Button size="sm" variant="secondary" disabled={!csv.trim() || importCsv.isPending} onClick={() => importCsv.mutate()}>
                <Upload /> Import
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Tournaments</CardTitle>
          <CardDescription>Link a tournament to this event in its settings.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(tournaments.data ?? [])
            .filter((t) => t.lanEventId === id)
            .map((t) => (
              <Button key={t.id} variant="outline" size="sm" asChild>
                <Link to={`/tournaments/${t.id}`}>
                  {t.name} <Badge variant="secondary">{t.status}</Badge>
                </Link>
              </Button>
            ))}
        </CardContent>
      </Card>
    </div>
  );
}
