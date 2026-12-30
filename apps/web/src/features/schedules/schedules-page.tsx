import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, Loader2, Pencil, Play, Plus, Timer, Trash2 } from "lucide-react";
import type { Schedule } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ServerPicker } from "@/components/shared/server-picker";
import { api } from "@/lib/api";
import { useCan, useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

type Draft = Omit<Schedule, "id" | "lastRunAt">;
const empty = (): Draft => ({ name: "", kind: "daily", time: "04:00", intervalMin: null, serverIds: [], commands: "", enabled: true });

export function SchedulesPage() {
  const canManage = useCan("schedules.manage");
  const qc = useQueryClient();
  const { data: servers = [] } = useServers();
  const names = new Map(servers.map((s) => [s.id, s.name]));
  const q = useQuery({ queryKey: ["schedules"], queryFn: api.schedules });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["schedules"] });
  const { t, tp, formatDateTime } = useT();
  const run = useMutation({
    mutationFn: (id: number) => api.runSchedule(id),
    onSuccess: (r) => {
      toast.success(tp("schedules.ran", r.results.length));
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteSchedule(id), onSuccess: refresh, onError: (e) => toast.error((e as Error).message) });
  const toggle = useMutation({
    mutationFn: (s: Schedule) => api.updateSchedule(s.id, { ...s, enabled: !s.enabled }),
    onSuccess: refresh,
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("schedules.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("schedules.subtitle")}</p>
        </div>
        {canManage && (
          <ScheduleDialog
            trigger={
              <Button>
                <Plus /> {t("schedules.new")}
              </Button>
            }
          />
        )}
      </div>
      {(q.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">{t("schedules.empty")}</p>}
      {q.data?.map((s) => (
        <Card key={s.id} className="py-3">
          <CardContent className="flex flex-wrap items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium">
                {s.kind === "daily" ? <CalendarClock className="size-4 text-muted-foreground" /> : <Timer className="size-4 text-muted-foreground" />}
                {s.name}
                <Badge variant={s.enabled ? "default" : "outline"}>{s.kind === "daily" ? t("schedules.dailyAt", { time: s.time ?? "" }) : t("messages.every", { n: s.intervalMin ?? 0 })}</Badge>
              </p>
              <p className="truncate font-mono text-xs text-muted-foreground">{s.commands.split("\n").join(" ; ")}</p>
              <p className="text-xs text-muted-foreground">
                {s.serverIds.map((id) => names.get(id) ?? `#${id}`).join(", ")}
                {s.lastRunAt && ` · ${t("schedules.lastRun", { time: formatDateTime(s.lastRunAt) })}`}
              </p>
            </div>
            {canManage && (
              <div className="flex items-center gap-1.5">
                <Switch checked={s.enabled} onCheckedChange={() => toggle.mutate(s)} aria-label={t("webhooks.enabled")} />
                <Button size="sm" variant="secondary" disabled={run.isPending} onClick={() => run.mutate(s.id)}>
                  <Play /> {t("schedules.runNow")}
                </Button>
                <ScheduleDialog
                  schedule={s}
                  trigger={
                    <Button size="icon-sm" variant="ghost" aria-label={t("common.edit")}>
                      <Pencil />
                    </Button>
                  }
                />
                <Button size="icon-sm" variant="ghost" aria-label={t("common.delete")} onClick={() => del.mutate(s.id)}>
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

function ScheduleDialog({ schedule, trigger }: { schedule?: Schedule; trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>(empty);
  const { t } = useT();
  useEffect(() => {
    if (open) setD(schedule ? { ...schedule } : empty());
  }, [open, schedule]);

  const save = useMutation({
    mutationFn: () => {
      const body: Draft = { ...d, time: d.kind === "daily" ? d.time : null, intervalMin: d.kind === "interval" ? d.intervalMin : null };
      return schedule ? api.updateSchedule(schedule.id, body) : api.createSchedule(body);
    },
    onSuccess: () => {
      toast.success(t("schedules.saved"));
      void qc.invalidateQueries({ queryKey: ["schedules"] });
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
            <DialogTitle>{schedule ? t("schedules.edit") : t("schedules.new")}</DialogTitle>
            <DialogDescription>{t("schedules.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="sname">{t("servers.name")}</Label>
            <Input id="sname" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} required maxLength={80} placeholder={t("schedules.namePlaceholder")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>{t("schedules.when")}</Label>
              <Select value={d.kind} onValueChange={(v) => setD({ ...d, kind: v as Draft["kind"], intervalMin: d.intervalMin ?? 30 })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">{t("schedules.everyDayAt")}</SelectItem>
                  <SelectItem value="interval">{t("schedules.everyXMinutes")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {d.kind === "daily" ? (
              <div className="grid gap-2">
                <Label htmlFor="stime">{t("schedules.time")}</Label>
                <Input id="stime" type="time" value={d.time ?? ""} onChange={(e) => setD({ ...d, time: e.target.value })} required />
              </div>
            ) : (
              <div className="grid gap-2">
                <Label htmlFor="sint">{t("schedules.minutes")}</Label>
                <Input id="sint" type="number" min={1} max={10080} value={d.intervalMin ?? ""} onChange={(e) => setD({ ...d, intervalMin: Number(e.target.value) })} required />
              </div>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="scmd">{t("schedules.commands")}</Label>
            <Textarea id="scmd" rows={5} className="font-mono text-xs" value={d.commands} onChange={(e) => setD({ ...d, commands: e.target.value })} required placeholder={'say "Server restarts in 1 minute"\nmp_restartgame 60'} />
          </div>
          <div className="grid gap-2">
            <Label>{t("common.servers")}</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={d.enabled} onCheckedChange={(v) => setD({ ...d, enabled: v })} /> {t("webhooks.enabled")}
          </label>
          <DialogFooter>
            <Button type="submit" disabled={save.isPending || d.serverIds.length === 0}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
