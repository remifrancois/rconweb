import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { AGENT_GAME_IDS, GAMES, type AgentGameId, type AgentInstance } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/lib/i18n";
import { call, err } from "@/features/agents/agent-utils";

export function InstanceDialog({ agentId, inst, trigger }: { agentId: string; inst?: AgentInstance; trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const { t } = useT();
  const [f, setF] = useState({ name: "", game: "cs2" as AgentGameId, port: 27015, map: "de_dust2", maxPlayers: 10, extraArgs: "", autoRestart: true, gslt: "" });
  useEffect(() => {
    if (!open) return;
    setId(inst?.id ?? "");
    setF(inst ? { name: inst.name, game: inst.game, port: inst.port, map: inst.map, maxPlayers: inst.maxPlayers, extraArgs: inst.extraArgs, autoRestart: inst.autoRestart, gslt: inst.gslt ?? "" } : { name: "", game: "cs2", port: 27015, map: "de_dust2", maxPlayers: 10, extraArgs: "", autoRestart: true, gslt: "" });
  }, [open, inst]);
  const save = useMutation({
    mutationFn: () => call("PUT", `/api/agents/${agentId}/instances/${id}`, { ...f, gslt: f.gslt || undefined }),
    onSuccess: () => {
      toast.success(t("agents.saved"));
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
            <DialogTitle>{inst ? t("servers.editTitle", { name: inst.name }) : t("agents.newInstance")}</DialogTitle>
            <DialogDescription>{t("agents.instanceDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>{t("agents.idFolder")}</Label>
              <Input value={id} disabled={!!inst} onChange={(e) => setId(e.target.value.toLowerCase())} pattern="[a-z0-9-]{1,32}" required placeholder="cs2-1" />
            </div>
            <div className="grid gap-2">
              <Label>{t("servers.name")}</Label>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={64} />
            </div>
            <div className="grid gap-2">
              <Label>{t("servers.game")}</Label>
              <Select value={f.game} onValueChange={(v) => setF({ ...f, game: v as AgentGameId })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AGENT_GAME_IDS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {GAMES[g].name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("agents.csOnly")}</p>
            </div>
            <div className="grid gap-2">
              <Label>{t("servers.port")}</Label>
              <Input type="number" min={1024} max={65535} value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} />
            </div>
            <div className="grid gap-2">
              <Label>{t("agents.startMap")}</Label>
              <Input value={f.map} onChange={(e) => setF({ ...f, map: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>{t("overview.slots")}</Label>
              <Input type="number" min={1} max={64} value={f.maxPlayers} onChange={(e) => setF({ ...f, maxPlayers: Number(e.target.value) })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{t("agents.extraArgs")}</Label>
            <Input className="font-mono" value={f.extraArgs} onChange={(e) => setF({ ...f, extraArgs: e.target.value })} placeholder="+game_type 0 +game_mode 1 -tickrate 128" />
          </div>
          {f.game !== "cs16" && (
            <div className="grid gap-2">
              <Label>{t("agents.gslt")}</Label>
              <Input value={f.gslt} onChange={(e) => setF({ ...f, gslt: e.target.value })} placeholder={t("agents.gsltPlaceholder")} />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.autoRestart} onCheckedChange={(v) => setF({ ...f, autoRestart: v })} /> {t("agents.autoRestart")}
          </label>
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
