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
import { ServerPicker } from "@/components/server-picker";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";

type Draft = Omit<SavedMessage, "id" | "lastSentAt">;

export function MessagesPage() {
  const canOperate = useCan("operator");
  const qc = useQueryClient();
  const { data: servers = [] } = useServers();
  const q = useQuery({ queryKey: ["messages"], queryFn: api.messages });
  const names = new Map(servers.map((s) => [s.id, s.name]));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["messages"] });

  const send = useMutation({
    mutationFn: (id: number) => api.sendMessage(id),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(`Sent, ${failed} servers failed`);
      else toast.success(`Sent to ${r.results.length} servers`);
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
          <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
          <p className="text-sm text-muted-foreground">Saved announcements. Send them now, or repeat them every X minutes.</p>
        </div>
        {canOperate && (
          <MessageDialog
            trigger={
              <Button>
                <Plus /> New message
              </Button>
            }
          />
        )}
      </div>
      {(q.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No message yet. Try “Visit our Discord: discord.gg/…”.</p>}
      {q.data?.map((m) => (
        <Card key={m.id} className="py-3">
          <CardContent className="flex flex-wrap items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{m.text}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {m.intervalMin ? (
                  <Badge variant={m.enabled ? "default" : "outline"} className="gap-1">
                    <Repeat className="size-3" /> every {m.intervalMin} min
                  </Badge>
                ) : (
                  <Badge variant="outline">manual</Badge>
                )}
                {m.serverIds.map((id) => names.get(id) ?? `#${id}`).join(", ") || "no server"}
                {m.lastSentAt && <span>· last sent {new Date(m.lastSentAt).toLocaleTimeString()}</span>}
              </p>
            </div>
            {canOperate && (
              <div className="flex items-center gap-1.5">
                {m.intervalMin && <Switch checked={m.enabled} onCheckedChange={() => toggle.mutate(m)} aria-label="Auto send" />}
                <Button size="sm" variant="secondary" disabled={send.isPending || m.serverIds.length === 0} onClick={() => send.mutate(m.id)}>
                  <Send /> Send now
                </Button>
                <MessageDialog
                  message={m}
                  trigger={
                    <Button size="icon-sm" variant="ghost" aria-label="Edit">
                      <Pencil />
                    </Button>
                  }
                />
                <Button size="icon-sm" variant="ghost" aria-label="Delete" onClick={() => del.mutate(m.id)}>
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
  const [d, setD] = useState<Draft>({ text: "", intervalMin: null, serverIds: [], enabled: true });
  useEffect(() => {
    if (open) setD(message ? { text: message.text, intervalMin: message.intervalMin, serverIds: message.serverIds, enabled: message.enabled } : { text: "", intervalMin: null, serverIds: [], enabled: true });
  }, [open, message]);

  const save = useMutation({
    mutationFn: () => (message ? api.updateMessage(message.id, d) : api.createMessage(d)),
    onSuccess: () => {
      toast.success("Message saved");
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
            <DialogTitle>{message ? "Edit message" : "New message"}</DialogTitle>
            <DialogDescription>Sent with the console “say” command. Quotes and semicolons are replaced.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="mtext">Text</Label>
            <Input id="mtext" value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} required maxLength={180} />
          </div>
          <div className="flex items-end gap-3">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="mint">Repeat every (minutes)</Label>
              <Input
                id="mint"
                type="number"
                min={1}
                max={1440}
                placeholder="manual only"
                value={d.intervalMin ?? ""}
                onChange={(e) => setD({ ...d, intervalMin: e.target.value ? Number(e.target.value) : null })}
              />
            </div>
            <label className="flex h-8 items-center gap-2 text-sm">
              <Switch checked={d.enabled} onCheckedChange={(v) => setD({ ...d, enabled: v })} /> Enabled
            </label>
          </div>
          <div className="grid gap-2">
            <Label>Servers</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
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
