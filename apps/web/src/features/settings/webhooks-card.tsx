import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, Plus, Send, Trash2 } from "lucide-react";
import type { Webhook, WebhookEvent } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useT, type TKey } from "@/lib/i18n";

const EVENT_LABEL: Record<WebhookEvent, TKey> = {
  "match-start": "webhooks.event.matchStart",
  "match-end": "webhooks.event.matchEnd",
  "series-end": "webhooks.event.seriesEnd",
  "tournament-end": "webhooks.event.tournamentEnd",
  ban: "webhooks.event.ban",
  "server-down": "webhooks.event.serverDown",
  "server-up": "webhooks.event.serverUp",
  "lan.schedule": "webhooks.event.lanSchedule",
  "lan.matchcall": "webhooks.event.lanMatchCall",
};

export function WebhooksCard() {
  const qc = useQueryClient();
  const { t } = useT();
  const q = useQuery({ queryKey: ["webhooks"], queryFn: api.webhooks });
  const [name, setName] = useState("Discord");
  const [kind, setKind] = useState<Webhook["kind"]>("discord");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(["match-end", "series-end", "tournament-end", "server-down"]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["webhooks"] });
  const err = (e: unknown) => toast.error((e as Error).message);
  const create = useMutation({
    mutationFn: () => api.createWebhook({ name, kind, url, events, enabled: true }),
    onSuccess: () => {
      setUrl("");
      refresh();
      toast.success(t("webhooks.added"));
    },
    onError: err,
  });
  const update = useMutation({ mutationFn: (w: Webhook) => api.updateWebhook(w.id, { name: w.name, kind: w.kind, events: w.events, enabled: w.enabled }), onSuccess: refresh, onError: err });
  const del = useMutation({ mutationFn: (id: number) => api.deleteWebhook(id), onSuccess: refresh, onError: err });
  const test = useMutation({ mutationFn: (id: number) => api.testWebhook(id), onSuccess: (r) => (r.ok ? toast.success(t("webhooks.testSent")) : toast.error(t("webhooks.testRejected"))), onError: err });
  const all = q.data?.events ?? (Object.keys(EVENT_LABEL) as WebhookEvent[]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4" /> {t("webhooks.title")}
        </CardTitle>
        <CardDescription>{t("webhooks.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {q.data?.webhooks.map((w) => (
          <div key={w.id} className="grid gap-2 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <span className="font-medium">{w.name}</span>
              <Badge variant="outline">{w.kind}</Badge>
              <span className="font-mono text-xs text-muted-foreground">{w.urlHost}</span>
              <div className="ml-auto flex items-center gap-1">
                <Switch checked={w.enabled} onCheckedChange={(v) => update.mutate({ ...w, enabled: v })} aria-label={t("webhooks.enabled")} />
                <Button size="icon-sm" variant="ghost" onClick={() => test.mutate(w.id)} aria-label={t("webhooks.sendTest")}>
                  <Send />
                </Button>
                <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(w.id)} aria-label={t("common.delete")}>
                  <Trash2 />
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {all.map((ev) => (
                <label key={ev} className="flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs">
                  <Checkbox checked={w.events.includes(ev)} onCheckedChange={(v) => update.mutate({ ...w, events: v ? [...w.events, ev] : w.events.filter((x) => x !== ev) })} />
                  {t(EVENT_LABEL[ev])}
                </label>
              ))}
            </div>
          </div>
        ))}
        <div className="grid gap-2 rounded-lg border border-dashed p-3">
          <div className="grid grid-cols-[8rem_7rem_1fr] gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("servers.name")} />
            <Select value={kind} onValueChange={(v) => setKind(v as Webhook["kind"])}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="discord">Discord</SelectItem>
                <SelectItem value="json">JSON</SelectItem>
              </SelectContent>
            </Select>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/…" type="url" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {all.map((ev) => (
              <label key={ev} className="flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs">
                <Checkbox checked={events.includes(ev)} onCheckedChange={(v) => setEvents(v ? [...events, ev] : events.filter((x) => x !== ev))} />
                {t(EVENT_LABEL[ev])}
              </label>
            ))}
          </div>
          <Button size="sm" className="justify-self-start" disabled={!url || !name || create.isPending} onClick={() => create.mutate()}>
            <Plus /> {t("webhooks.add")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
