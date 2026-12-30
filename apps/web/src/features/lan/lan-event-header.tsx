import { Link, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { MonitorPlay, Pencil, PlayCircle, Trash2 } from "lucide-react";
import { type LanEvent } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { LanDialog } from "@/features/lan/lan-dialog";

export function LanEventHeader({ e, closed }: { e: LanEvent; closed: boolean }) {
  const canManage = useCan("lan.manage");
  const navigate = useNavigate();
  const { t: tr, formatDateTime } = useT();
  const del = useMutation({ mutationFn: () => api.deleteLan(e.id), onSuccess: () => navigate("/lan"), onError: (x) => toast.error((x as Error).message) });
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          {e.name} {closed && <Badge variant="secondary">{tr("lanx.closed")}</Badge>}
        </h1>
        <p className="text-sm text-muted-foreground">
          {e.venue && `${e.venue} · `}
          {e.startsAt ? formatDateTime(e.startsAt) : tr("lan.noDate")}
          {e.endsAt && ` → ${formatDateTime(e.endsAt)}`}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" asChild>
          <Link to={`/wall/${e.id}`} target="_blank">
            <MonitorPlay /> {tr("lan.wallView")}
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to={`/live/${e.id}`} target="_blank">
            <PlayCircle /> {tr("lanx.nowPlaying")}
          </Link>
        </Button>
        {canManage && (
          <>
            <LanDialog
              event={e}
              trigger={
                <Button variant="outline">
                  <Pencil /> {tr("common.edit")}
                </Button>
              }
            />
            <Button variant="ghost" size="icon" aria-label={tr("lan.delete")} onClick={() => confirm(tr("tournament.deleteConfirm", { name: e.name })) && del.mutate()}>
              <Trash2 />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

