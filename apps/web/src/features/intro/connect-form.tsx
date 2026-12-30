import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { GAMES, type GameId, type ServerInput } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { splitAddress } from "@/features/intro/address";
import { ServerHints } from "@/features/servers/server-hints";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** Address and RCON password of one server. Saves it, then checks that it answers and accepts the password. */
export function ConnectForm({ game, onBack, onDone }: { game: GameId; onBack: () => void; onDone: (serverId: number) => void }) {
  const module = GAMES[game];
  const rcon = module.caps.rcon;
  const qc = useQueryClient();
  const { t } = useT();
  const [host, setHost] = useState("");
  const [port, setPort] = useState(module.defaultPort);
  const [rconPort, setRconPort] = useState(module.defaultRconPort);
  const [password, setPassword] = useState("");
  /** Set once the server is stored: a second try updates it instead of adding a duplicate. */
  const [savedId, setSavedId] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const connect = useMutation({
    mutationFn: async (input: ServerInput) => {
      const server = savedId === null ? await api.createServer(input) : await api.updateServer(savedId, input);
      setSavedId(server.id);
      void qc.invalidateQueries({ queryKey: ["servers"] });
      // The player list goes through RCON when the game has it, so it also proves the password.
      const [status, players] = await Promise.all([api.refresh(server.id), rcon ? api.players(server.id) : null]);
      const address = `${input.host}:${input.port}`;
      if (players?.rconError) {
        return { id: server.id, problem: t(status.online ? "intro.rconFailed" : "intro.noAnswer", { address, error: players.rconError }) };
      }
      if (!rcon && !status.online) return { id: server.id, problem: t("intro.noAnswer", { address, error: status.error ?? t("servers.offline") }) };
      return { id: server.id, problem: null };
    },
    onSuccess: (r) => {
      setProblem(r.problem);
      if (r.problem) return;
      toast.success(t("servers.added"));
      onDone(r.id);
    },
    onError: (e) => setProblem((e as Error).message),
  });

  /** "1.2.3.4:27016" pasted in the address field fills both fields. */
  const applyAddress = () => {
    const parts = splitAddress(host);
    if (!parts) return { host, port };
    setHost(parts.host);
    setPort(parts.port);
    return parts;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    const address = applyAddress();
    connect.mutate({
      name: `${module.short} ${address.host}:${address.port}`.slice(0, 80),
      game,
      ...address,
      rconPort: rcon ? rconPort : null,
      rconPassword: rcon ? password : undefined,
      adminPlugin: "none",
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t("intro.connectTitle", { game: module.name })}</DialogTitle>
        <DialogDescription>{t(rcon ? "servers.formDescription" : "servers.noRconGame")}</DialogDescription>
      </DialogHeader>

      <div className={module.defaultRconPort ? "grid grid-cols-[1fr_6rem_6rem] gap-3" : "grid grid-cols-[1fr_6rem] gap-3"}>
        <div className="grid gap-2">
          <Label htmlFor="intro-host">{t("servers.host")}</Label>
          <Input id="intro-host" value={host} onChange={(e) => setHost(e.target.value.trim())} onBlur={applyAddress} placeholder="192.168.1.50" required autoFocus />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="intro-port">{t("servers.port")}</Label>
          <Input id="intro-port" type="number" min={1} max={65535} value={port || ""} onChange={(e) => setPort(Number(e.target.value))} required />
        </div>
        {module.defaultRconPort && (
          <div className="grid gap-2">
            <Label htmlFor="intro-rcon-port">{t("servers.rconPort")}</Label>
            <Input id="intro-rcon-port" type="number" min={1} max={65535} value={rconPort ?? ""} onChange={(e) => setRconPort(Number(e.target.value) || null)} required />
          </div>
        )}
      </div>

      {rcon && (
        <div className="grid gap-2">
          <Label htmlFor="intro-password">{t("servers.rconPassword")}</Label>
          <Input
            id="intro-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t(module.protocol === "minecraft-tcp" ? "servers.rconPasswordMinecraft" : "servers.rconPasswordHint")}
            maxLength={128}
            required
          />
        </div>
      )}
      <ServerHints game={game} port={port} />

      {problem && (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{problem}</p>
            {savedId !== null && <p>{t("intro.savedAnyway")}</p>}
          </AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        {savedId === null ? (
          <Button type="button" variant="outline" onClick={onBack} disabled={connect.isPending}>
            {t("intro.back")}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => onDone(savedId)} disabled={connect.isPending}>
            {t("intro.openAnyway")}
          </Button>
        )}
        <Button type="submit" disabled={connect.isPending}>
          {connect.isPending && <Loader2 className="animate-spin" />}
          {t(savedId === null ? "intro.connect" : "intro.retry")}
        </Button>
      </DialogFooter>
    </form>
  );
}
