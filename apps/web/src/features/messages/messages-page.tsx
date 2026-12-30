import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Repeat, Send, Trash2 } from "lucide-react";
import type { SavedMessage } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ServerPicker } from "@/components/shared/server-picker";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

type Draft = Omit<SavedMessage, "id" | "lastSentAt">;

export function MessagesPage() {
  const canOperate = useCan("chat.send");
  const qc = useQueryClient();
  const { data: servers = [] } = useServers();
  const q = useQuery({ queryKey: ["messages"], queryFn: api.messages });
  const names = new Map(servers.map((s) => [s.id, s.name]));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["messages"] });
  const { t, tp, formatTime } = useT();

  const send = useMutation({
    mutationFn: (id: number) => api.sendMessage(id),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(tp("messages.sentFailed", failed));
      else toast.success(tp("broadcast.sent", r.results.length));
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteMessage(id), onSuccess: refresh, onError: (e) => toast.error((e as Error).message) });
  const toggle = useMutation({
    mutationFn: (m: SavedMessage) => api.updateMessage(m.id, { text: m.text, intervalMin: m.intervalMin, serverIds: m.serverIds, enabled: !m.enabled }),
    onSuccess: refresh,
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.messages")}</h1>
          <p className="text-sm text-muted-foreground">{t("messages.subtitle")}</p>
        </div>
        {canOperate && (
          <MessageDialog
            trigger={
              <Button>
                <Plus /> {t("messages.new")}
              </Button>
            }
          />
        )}
      </div>
      {(q.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">{t("messages.empty")}</p>}
      {q.data?.map((m) => (
        <Card key={m.id} className="py-3">
          <CardContent className="flex flex-wrap items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{m.text}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {m.intervalMin ? (
                  <Badge variant={m.enabled ? "default" : "outline"} className="gap-1">
                    <Repeat className="size-3" /> {t("messages.every", { n: m.intervalMin })}
                  </Badge>
                ) : (
                  <Badge variant="outline">{t("messages.manual")}</Badge>
                )}
                {m.serverIds.map((id) => names.get(id) ?? `#${id}`).join(", ") || t("messages.noServer")}
                {m.lastSentAt && <span>· {t("messages.lastSent", { time: formatTime(m.lastSentAt) })}</span>}
              </p>
            </div>
            {canOperate && (
              <div className="flex items-center gap-1.5">
                {m.intervalMin && <Switch checked={m.enabled} onCheckedChange={() => toggle.mutate(m)} aria-label={t("messages.autoSend")} />}
                <Button size="sm" variant="secondary" disabled={send.isPending || m.serverIds.length === 0} onClick={() => send.mutate(m.id)}>
                  <Send /> {t("messages.sendNow")}
                </Button>
                <MessageDialog
                  message={m}
                  trigger={
                    <Button size="icon-sm" variant="ghost" aria-label={t("common.edit")}>
                      <Pencil />
                    </Button>
                  }
                />
                <Button size="icon-sm" variant="ghost" aria-label={t("common.delete")} onClick={() => del.mutate(m.id)}>
                  <Trash2 />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function MessageDialog({ message, trigger }: { message?: SavedMessage; trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { t } = useT();
  const [d, setD] = useState<Draft>({ text: "", intervalMin: null, serverIds: [], enabled: true });
  useEffect(() => {
    if (open) setD(message ? { text: message.text, intervalMin: message.intervalMin, serverIds: message.serverIds, enabled: message.enabled } : { text: "", intervalMin: null, serverIds: [], enabled: true });
  }, [open, message]);

  const save = useMutation({
    mutationFn: () => (message ? api.updateMessage(message.id, d) : api.createMessage(d)),
    onSuccess: () => {
      toast.success(t("messages.saved"));
      void qc.invalidateQueries({ queryKey: ["messages"] });
      setOpen(false);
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
            <DialogTitle>{message ? t("messages.edit") : t("messages.new")}</DialogTitle>
            <DialogDescription>{t("messages.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="mtext">{t("messages.text")}</Label>
            <Input id="mtext" value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} required maxLength={180} />
          </div>
          <div className="flex items-end gap-3">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="mint">{t("messages.repeatEvery")}</Label>
              <Input
                id="mint"
                type="number"
                min={1}
                max={1440}
                placeholder={t("messages.manualOnly")}
                value={d.intervalMin ?? ""}
                onChange={(e) => setD({ ...d, intervalMin: e.target.value ? Number(e.target.value) : null })}
              />
            </div>
            <label className="flex h-8 items-center gap-2 text-sm">
              <Switch checked={d.enabled} onCheckedChange={(v) => setD({ ...d, enabled: v })} /> {t("webhooks.enabled")}
            </label>
          </div>
          <div className="grid gap-2">
            <Label>{t("common.servers")}</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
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
