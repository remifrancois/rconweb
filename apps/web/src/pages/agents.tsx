import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileCog, HardDrive, Link2, Loader2, Play, Plus, RefreshCw, RotateCcw, Save, Square, TerminalSquare, Trash2, Wrench } from "lucide-react";
import { GAMES, GAME_IDS, type AgentBundle, type AgentInfo, type AgentInstance, type AgentRecord, type GameId } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { GameBadge } from "@/components/server-bits";

type AgentRow = { agent: AgentRecord; info: AgentInfo | null; error: string | null };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, credentials: "same-origin", headers: body !== undefined ? { "content-type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `${res.status}`);
  return data as T;
}

const err = (e: unknown) => toast.error((e as Error).message);

function downloadBundle(b: AgentBundle) {
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `rcon-agent-${b.agentId}.bundle.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function AgentsPage() {
  const q = useQuery({ queryKey: ["agents"], queryFn: () => call<AgentRow[]>("GET", "/api/agents"), refetchInterval: 15_000 });
  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Server manager</h1>
          <p className="text-sm text-muted-foreground">
            Install, update, start and stop dedicated servers through the RCON Admin agent running on each game host (SteamCMD, supervision, cfg files). The panel talks to
            agents over mutual TLS with certificates it issues.
          </p>
        </div>
        <EnrollDialog
          trigger={
            <Button>
              <Plus /> Add agent
            </Button>
          }
        />
      </div>
      {q.data?.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="grid gap-2 py-8 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">No agent yet.</p>
            <ol className="ml-4 list-decimal space-y-1">
              <li>Click “Add agent” and download the enrollment bundle.</li>
              <li>
                On the game host: <span className="font-mono">pnpm --filter @rcon/agent build</span>, then <span className="font-mono">node apps/agent/dist/index.js enroll bundle.json</span>.
              </li>
              <li>
                Start it with <span className="font-mono">node apps/agent/dist/index.js --config agent.json</span> (listenHost = the host's LAN IP).
              </li>
            </ol>
          </CardContent>
        </Card>
      )}
      {q.data?.map((r) => (
        <AgentCard key={r.agent.id} row={r} />
      ))}
    </div>
  );
}

function EnrollDialog({ trigger }: { trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://192.168.1.20:8744");
  const [bundle, setBundle] = useState<AgentBundle | null>(null);
  const create = useMutation({
    mutationFn: () => call<{ agent: AgentRecord; bundle: AgentBundle }>("POST", "/api/agents", { id, name, url }),
    onSuccess: (r) => {
      setBundle(r.bundle);
      void qc.invalidateQueries({ queryKey: ["agents"] });
    },
    onError: err,
  });
  useEffect(() => {
    if (!open) setBundle(null);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a game host agent</DialogTitle>
          <DialogDescription>The panel issues a certificate for this agent. The bundle contains its private key: copy it to the host over a private channel, then delete the download.</DialogDescription>
        </DialogHeader>
        {bundle ? (
          <div className="grid gap-3">
            <Alert>
              <AlertDescription>The bundle is shown once. If you lose it, use “New certificate” on the agent.</AlertDescription>
            </Alert>
            <Button onClick={() => downloadBundle(bundle)}>
              <Download /> Download bundle
            </Button>
          </div>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="aid">Id</Label>
                <Input id="aid" value={id} onChange={(e) => setId(e.target.value.toLowerCase())} pattern="[a-z0-9-]{1,32}" required placeholder="lan-box-1" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="aname">Name</Label>
                <Input id="aname" value={name} onChange={(e) => setName(e.target.value)} required maxLength={64} placeholder="LAN box 1" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="aurl">Agent URL</Label>
              <Input id="aurl" value={url} onChange={(e) => setUrl(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Loader2 className="animate-spin" />}
                Create and issue certificate
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AgentCard({ row }: { row: AgentRow }) {
  const qc = useQueryClient();
  const a = row.agent;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["agents"] });
  const reissue = useMutation({ mutationFn: () => call<{ bundle: AgentBundle }>("POST", `/api/agents/${a.id}/bundle`, {}), onSuccess: (r) => downloadBundle(r.bundle), onError: err });
  const del = useMutation({ mutationFn: () => call("DELETE", `/api/agents/${a.id}`), onSuccess: refresh, onError: err });
  const steamcmd = useMutation({ mutationFn: () => call("POST", `/api/agents/${a.id}/steamcmd`, {}), onSuccess: () => toast.success("SteamCMD download started"), onError: err });

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <CardTitle className="text-base">{a.name}</CardTitle>
          <span className="font-mono text-xs text-muted-foreground">{a.url}</span>
          {row.info ? <Badge>online</Badge> : <Badge variant="destructive">unreachable</Badge>}
          <div className="ml-auto flex gap-1.5">
            {row.info && !row.info.steamcmd && (
              <Button size="sm" variant="secondary" onClick={() => steamcmd.mutate()}>
                <Download /> Install SteamCMD
              </Button>
            )}
            <InstanceDialog
              agentId={a.id}
              trigger={
                <Button size="sm" variant="outline" disabled={!row.info}>
                  <Plus /> Server
                </Button>
              }
            />
            <Button size="sm" variant="ghost" onClick={() => reissue.mutate()}>
              New certificate
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Remove agent" onClick={() => confirm(`Remove ${a.name} from the panel? The agent keeps running.`) && del.mutate()}>
              <Trash2 />
            </Button>
          </div>
        </div>
        <CardDescription>
          {row.info ? `${row.info.hostname} · ${row.info.platform}/${row.info.arch} · agent ${row.info.version} · SteamCMD ${row.info.steamcmd ? "ready" : "missing"}` : row.error}
        </CardDescription>
      </CardHeader>
      {row.info && (
        <CardContent className="grid gap-2">
          {row.info.instances.length === 0 && <p className="text-sm text-muted-foreground">No server on this host yet.</p>}
          {row.info.instances.map((i) => (
            <InstanceRow key={i.id} agentId={a.id} inst={i} />
          ))}
        </CardContent>
      )}
    </Card>
  );
}

function InstanceRow({ agentId, inst }: { agentId: string; inst: AgentInstance }) {
  const qc = useQueryClient();
  const base = `/api/agents/${agentId}/instances/${inst.id}`;
  const act = useMutation({
    mutationFn: (action: string) => call("POST", `${base}/${action}`, {}),
    onSuccess: (_r, action) => {
      toast.success(`${inst.name}: ${action}${action === "install" || action === "update" || action === "validate" ? " started (SteamCMD)" : ""}`);
      void qc.invalidateQueries({ queryKey: ["agents"] });
    },
    onError: err,
  });
  const link = useMutation({
    mutationFn: () => call<{ restartNeeded: boolean }>("POST", `${base}/link`, {}),
    onSuccess: (r) => {
      toast.success(`Added to the panel with a new RCON password${r.restartNeeded ? ". Restart the server to apply it" : ""}`);
      void qc.invalidateQueries({ queryKey: ["servers"] });
    },
    onError: err,
  });
  const del = useMutation({ mutationFn: () => call("DELETE", `${base}?files=false`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["agents"] }), onError: err });
  const s = inst.status;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
      <span className={`size-2 rounded-full ${s.running ? "bg-emerald-500" : "bg-muted-foreground"}`} />
      <span className="font-medium">{inst.name}</span>
      <GameBadge game={inst.game} />
      <span className="font-mono text-xs text-muted-foreground">
        :{inst.port} · {inst.map} · {inst.maxPlayers} slots
      </span>
      {!s.installed && <Badge variant="outline">not installed</Badge>}
      {s.restarts > 0 && <Badge variant="outline">{s.restarts} restarts</Badge>}
      {s.lastExit && !s.running && <span className="text-xs text-muted-foreground">exit {s.lastExit.code ?? s.lastExit.signal}</span>}
      <div className="ml-auto flex flex-wrap gap-1">
        <Button size="xs" variant="outline" disabled={act.isPending} onClick={() => act.mutate(s.installed ? "update" : "install")}>
          <Wrench /> {s.installed ? "Update" : "Install"}
        </Button>
        {s.running ? (
          <>
            <Button size="xs" variant="outline" onClick={() => act.mutate("restart")}>
              <RotateCcw /> Restart
            </Button>
            <Button size="xs" variant="outline" onClick={() => act.mutate("stop")}>
              <Square /> Stop
            </Button>
          </>
        ) : (
          <Button size="xs" disabled={!s.installed} onClick={() => act.mutate("start")}>
            <Play /> Start
          </Button>
        )}
        <ConsoleDialog base={base} name={inst.name} />
        <FilesDialog base={base} name={inst.name} disabled={!s.installed} />
        <Button size="xs" variant="outline" disabled={!s.installed || link.isPending} onClick={() => link.mutate()}>
          <Link2 /> Add to panel
        </Button>
        <InstanceDialog
          agentId={agentId}
          inst={inst}
          trigger={
            <Button size="xs" variant="ghost">
              Edit
            </Button>
          }
        />
        <Button size="icon-xs" variant="ghost" aria-label="Remove server" disabled={s.running} onClick={() => confirm(`Remove ${inst.name}? Files stay on disk.`) && del.mutate()}>
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}

function InstanceDialog({ agentId, inst, trigger }: { agentId: string; inst?: AgentInstance; trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [f, setF] = useState({ name: "", game: "cs2" as GameId, port: 27015, map: "de_dust2", maxPlayers: 10, extraArgs: "", autoRestart: true, gslt: "" });
  useEffect(() => {
    if (!open) return;
    setId(inst?.id ?? "");
    setF(inst ? { name: inst.name, game: inst.game, port: inst.port, map: inst.map, maxPlayers: inst.maxPlayers, extraArgs: inst.extraArgs, autoRestart: inst.autoRestart, gslt: inst.gslt ?? "" } : { name: "", game: "cs2", port: 27015, map: "de_dust2", maxPlayers: 10, extraArgs: "", autoRestart: true, gslt: "" });
  }, [open, inst]);
  const save = useMutation({
    mutationFn: () => call("PUT", `/api/agents/${agentId}/instances/${id}`, { ...f, gslt: f.gslt || undefined }),
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["agents"] });
      setOpen(false);
    },
    onError: err,
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{inst ? `Edit ${inst.name}` : "New dedicated server"}</DialogTitle>
            <DialogDescription>Then click Install: SteamCMD downloads the game server (several GB for CS2).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Id (folder)</Label>
              <Input value={id} disabled={!!inst} onChange={(e) => setId(e.target.value.toLowerCase())} pattern="[a-z0-9-]{1,32}" required placeholder="cs2-1" />
            </div>
            <div className="grid gap-2">
              <Label>Name</Label>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={64} />
            </div>
            <div className="grid gap-2">
              <Label>Game</Label>
              <Select value={f.game} onValueChange={(v) => setF({ ...f, game: v as GameId })}>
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
            <div className="grid gap-2">
              <Label>Port</Label>
              <Input type="number" min={1024} max={65535} value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} />
            </div>
            <div className="grid gap-2">
              <Label>Start map</Label>
              <Input value={f.map} onChange={(e) => setF({ ...f, map: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>Slots</Label>
              <Input type="number" min={1} max={64} value={f.maxPlayers} onChange={(e) => setF({ ...f, maxPlayers: Number(e.target.value) })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Extra launch arguments</Label>
            <Input className="font-mono" value={f.extraArgs} onChange={(e) => setF({ ...f, extraArgs: e.target.value })} placeholder="+game_type 0 +game_mode 1 -tickrate 128" />
          </div>
          {f.game !== "cs16" && (
            <div className="grid gap-2">
              <Label>Game Server Login Token (GSLT)</Label>
              <Input value={f.gslt} onChange={(e) => setF({ ...f, gslt: e.target.value })} placeholder="needed for public servers; write-only" />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.autoRestart} onCheckedChange={(v) => setF({ ...f, autoRestart: v })} /> Restart automatically if it crashes
          </label>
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

function ConsoleDialog({ base, name }: { base: string; name: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["agent-console", base], queryFn: () => call<{ lines: string[] }>("GET", `${base}/console?lines=400`), enabled: open, refetchInterval: open ? 2000 : false });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="outline">
          <TerminalSquare /> Console
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{name} · process output</DialogTitle>
          <DialogDescription>stdout and stderr of the dedicated server, refreshed every 2 s.</DialogDescription>
        </DialogHeader>
        <pre className="h-[60vh] overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">{q.data?.lines.join("\n") ?? "…"}</pre>
      </DialogContent>
    </Dialog>
  );
}

function FilesDialog({ base, name, disabled }: { base: string; name: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState("cfg/server.cfg");
  const [content, setContent] = useState("");
  const files = useQuery({ queryKey: ["agent-files", base], queryFn: () => call<{ name: string; dir: boolean; size: number }[]>("GET", `${base}/files?dir=cfg`), enabled: open });
  const load = useMutation({ mutationFn: (p: string) => call<{ content: string }>("GET", `${base}/file?path=${encodeURIComponent(p)}`), onSuccess: (r) => setContent(r.content), onError: (e) => (setContent(""), err(e)) });
  const save = useMutation({ mutationFn: () => call("PUT", `${base}/file`, { path: file, content }), onSuccess: () => toast.success(`${file} saved`), onError: err });
  useEffect(() => {
    if (open) load.mutate(file);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="outline" disabled={disabled}>
          <FileCog /> Files
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{name} · config files</DialogTitle>
          <DialogDescription>Only cfg files, mapcycle and motd can be edited. Changes apply on the next map or restart.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
          <div className="grid max-h-[60vh] content-start gap-1 overflow-y-auto">
            {["cfg/server.cfg", "mapcycle.txt", "motd.txt"].map((p) => (
              <Button key={p} size="xs" variant={p === file ? "secondary" : "ghost"} className="justify-start font-mono" onClick={() => (setFile(p), load.mutate(p))}>
                {p}
              </Button>
            ))}
            {files.data
              ?.filter((x) => !x.dir && `cfg/${x.name}` !== "cfg/server.cfg")
              .map((x) => (
                <Button key={x.name} size="xs" variant={`cfg/${x.name}` === file ? "secondary" : "ghost"} className="justify-start font-mono" onClick={() => (setFile(`cfg/${x.name}`), load.mutate(`cfg/${x.name}`))}>
                  cfg/{x.name}
                </Button>
              ))}
            <Button size="xs" variant="ghost" onClick={() => void files.refetch()}>
              <RefreshCw /> Refresh
            </Button>
          </div>
          <div className="grid gap-2">
            <Input className="font-mono" value={file} onChange={(e) => setFile(e.target.value)} />
            <Textarea rows={22} className="font-mono text-xs" value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
            <Button className="justify-self-end" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save /> Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
