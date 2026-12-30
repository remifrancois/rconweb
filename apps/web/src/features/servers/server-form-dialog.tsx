import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { GAMES, PLUGIN_LABELS, gamesByFamily, type AdminPlugin, type GameId, type ServerConfig, type ServerInput } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ServerHints } from "@/features/servers/server-hints";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface Props {
  server?: ServerConfig;
  /** Prefill for a new server (e.g. from the Scan page). */
  initial?: Partial<ServerInput>;
  trigger: ReactNode;
  onSaved?: (s: ServerConfig) => void;
}

const empty = (): ServerInput => ({
  name: "",
  game: "cs2",
  host: "",
  port: 27015,
  rconPort: null,
  rconUser: "",
  rconPassword: "",
  adminPlugin: "none",
  group: "",
  notes: "",
});

export function ServerFormDialog({ server, initial, trigger, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ServerInput>(empty);
  const qc = useQueryClient();
  const { t, tx } = useT();

  // A stable key: callers pass `initial` inline, a new object on every render.
  const initialKey = JSON.stringify(initial ?? {});
  useEffect(() => {
    if (!open) return;
    setForm(
      server
        ? {
            name: server.name,
            game: server.game,
            host: server.host,
            port: server.port,
            rconPort: server.rconPort,
            rconUser: server.rconUser,
            rconPassword: "",
            adminPlugin: server.adminPlugin,
            group: server.group,
            notes: server.notes,
          }
        : { ...empty(), ...(JSON.parse(initialKey) as Partial<ServerInput>) },
    );
  }, [open, server, initialKey]);

  const save = useMutation({
    mutationFn: (input: ServerInput) => (server ? api.updateServer(server.id, input) : api.createServer(input)),
    onSuccess: (s) => {
      toast.success(server ? t("servers.updated") : t("servers.added"));
      void qc.invalidateQueries({ queryKey: ["servers"] });
      void qc.invalidateQueries({ queryKey: ["server", s.id] });
      setOpen(false);
      onSaved?.(s);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const set = <K extends keyof ServerInput>(k: K, v: ServerInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const module = GAMES[form.game];
  const plugins = module.plugins;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ ...form, rconPassword: form.rconPassword || undefined });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{server ? t("servers.editTitle", { name: server.name }) : t("servers.addTitle")}</DialogTitle>
            <DialogDescription>{t("servers.formDescription")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="name">{t("servers.name")}</Label>
            <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="LAN #1 – Scrim" required maxLength={80} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>{t("servers.game")}</Label>
              <Select
                value={form.game}
                onValueChange={(v) => {
                  const g = v as GameId;
                  setForm((f) => ({
                    ...f,
                    game: g,
                    // Follow the module's default port as long as the user has not typed another one.
                    port: f.port === GAMES[f.game].defaultPort ? GAMES[g].defaultPort : f.port,
                    rconPort: null,
                    rconUser: "",
                    adminPlugin: GAMES[g].plugins.includes(f.adminPlugin) ? f.adminPlugin : "none",
                  }));
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {gamesByFamily().map((fam) => (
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
            <div className="grid gap-2">
              <Label>{t("servers.adminPlugin")}</Label>
              <Select value={form.adminPlugin} onValueChange={(v) => set("adminPlugin", v as AdminPlugin)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {plugins.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p === "none" ? t("servers.pluginNone") : PLUGIN_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className={module.caps.rcon ? "grid grid-cols-[1fr_6rem_6rem] gap-3" : "grid grid-cols-[1fr_6rem] gap-3"}>
            <div className="grid gap-2">
              <Label htmlFor="host">{t("servers.host")}</Label>
              <Input id="host" value={form.host} onChange={(e) => set("host", e.target.value.trim())} placeholder="192.168.1.50" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="port">{t("servers.port")}</Label>
              <Input id="port" type="number" min={1} max={65535} value={form.port} onChange={(e) => set("port", Number(e.target.value))} required />
            </div>
            {module.caps.rcon && (
              <div className="grid gap-2">
                <Label htmlFor="rconPort">{t("servers.rconPort")}</Label>
                <Input
                  id="rconPort"
                  type="number"
                  min={1}
                  max={65535}
                  placeholder={module.defaultRconPort ? String(module.defaultRconPort) : t("servers.rconPortSame")}
                  value={form.rconPort ?? ""}
                  onChange={(e) => set("rconPort", e.target.value ? Number(e.target.value) : null)}
                />
              </div>
            )}
          </div>

          {module.rconUser !== null && (
            <div className="grid gap-2">
              <Label htmlFor="rconUser">{t("servers.rconUser")}</Label>
              <Input id="rconUser" autoComplete="off" value={form.rconUser ?? ""} onChange={(e) => set("rconUser", e.target.value)} placeholder={module.rconUser} maxLength={64} />
            </div>
          )}
          {module.caps.rcon ? (
            <div className="grid gap-2">
              <Label htmlFor="rconPassword">{t("servers.rconPassword")}</Label>
              <Input
                id="rconPassword"
                type="password"
                autoComplete="new-password"
                value={form.rconPassword ?? ""}
                onChange={(e) => set("rconPassword", e.target.value)}
                placeholder={server?.hasPassword ? t("servers.rconPasswordKeep") : t(module.protocol === "minecraft-tcp" ? "servers.rconPasswordMinecraft" : "servers.rconPasswordHint")}
              />
            </div>
          ) : (
            <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">{t("servers.noRconGame")}</p>
          )}
          <ServerHints game={form.game} port={form.port} />

          <div className="grid gap-2">
            <Label htmlFor="group">{t("servers.group")}</Label>
            <Input id="group" value={form.group ?? ""} onChange={(e) => set("group", e.target.value)} placeholder={t("servers.groupPlaceholder")} maxLength={60} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="notes">{t("servers.notes")}</Label>
            <Textarea id="notes" rows={2} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {server ? t("common.save") : t("servers.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
