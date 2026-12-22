import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BellRing, CalendarClock, Pencil, Plus, Trash2 } from "lucide-react";
import type { LanScheduleItem, TournamentRecord } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { onError, useRefresh } from "./hooks";
import { ScheduleForm } from "./schedule-form";
import { classifySchedule } from "./schedule-utils";

export function ScheduleTab({ eventId, tournaments, closed }: { eventId: number; tournaments: TournamentRecord[]; closed: boolean }) {
  const { t, formatDateTime } = useT();
  const canEdit = useCan("operator") && !closed;
  const refresh = useRefresh(eventId);
  const q = useQuery({ queryKey: ["lan-schedule", eventId], queryFn: () => lanApi.schedule(eventId) });
  const [editing, setEditing] = useState<LanScheduleItem | "new" | null>(null);
  const del = useMutation({ mutationFn: (id: number) => lanApi.deleteScheduleItem(id), onSuccess: () => refresh("lan-schedule", "lan-screen"), onError });
  const rows = classifySchedule(q.data ?? [], new Date());

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <CalendarClock className="size-4" /> {t("lanx.schedule.title2")}
          </span>
          {canEdit && !editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
              <Plus /> {t("lanx.schedule.add")}
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {editing && <ScheduleForm key={editing === "new" ? "new" : editing.id} eventId={eventId} item={editing === "new" ? null : editing} tournaments={tournaments} onDone={() => setEditing(null)} />}
        <ul className="divide-y rounded-lg border">
          {rows.map(({ item, phase }) => (
            <li key={item.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2 text-sm", phase === "past" && "text-muted-foreground", phase === "now" && "bg-muted font-medium")}>
              <span className="w-36 font-mono text-xs">{formatDateTime(item.at, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>
              <span className="min-w-0 flex-1">
                {item.title}
                {item.description && <span className="block text-xs font-normal text-muted-foreground">{item.description}</span>}
              </span>
              <Badge variant="outline">{t(`lanx.kind.${item.kind}`)}</Badge>
              {phase === "now" && <Badge>{t("lanx.phase.now")}</Badge>}
              {phase === "next" && <Badge variant="secondary">{t("lanx.phase.next")}</Badge>}
              {item.announceMin !== null && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground" title={item.announcedAt ? t("lanx.schedule.sent") : t("lanx.schedule.pending")}>
                  <BellRing className={cn("size-3.5", item.announcedAt && "opacity-40")} /> {item.announceMin} min
                </span>
              )}
              {canEdit && (
                <>
                  <Button size="icon-xs" variant="ghost" aria-label={t("common.edit")} onClick={() => setEditing(item)}>
                    <Pencil />
                  </Button>
                  <Button size="icon-xs" variant="ghost" aria-label={t("common.remove")} onClick={() => del.mutate(item.id)}>
                    <Trash2 />
                  </Button>
                </>
              )}
            </li>
          ))}
          {rows.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t("lanx.schedule.empty")}</li>}
        </ul>
        <p className="text-xs text-muted-foreground">{t("lanx.schedule.hint")}</p>
      </CardContent>
    </Card>
  );
}
