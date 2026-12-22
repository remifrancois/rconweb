import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Check, Clock, Trash2, X } from "lucide-react";
import type { LanRegStatus, LanRegistration } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { lanApi } from "@/lib/api-lan";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

export function RegistrationCard({ r, eventId, canEdit }: { r: LanRegistration; eventId: number; canEdit: boolean }) {
  const { t } = useT();
  const refresh = useRefresh(eventId);
  const done = () => refresh("lan-registrations", "lan-players", "lan-screen");
  const setStatus = useMutation({
    mutationFn: (s: LanRegStatus) => lanApi.setRegistrationStatus(r.id, s, r.issues.length > 0 && s === "accepted"),
    onSuccess: done,
    onError,
  });
  const del = useMutation({ mutationFn: () => lanApi.deleteRegistration(r.id), onSuccess: done, onError });
  const accept = () => {
    if (r.issues.length && !confirm(t("lanx.reg.acceptAnyway"))) return;
    setStatus.mutate("accepted");
  };
  return (
    <li className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{r.team}</strong>
        {r.tag && <Badge variant="outline">{r.tag}</Badge>}
        <Badge variant={r.status === "accepted" ? "default" : r.status === "rejected" ? "destructive" : "secondary"}>{t(`lanx.reg.status.${r.status}`)}</Badge>
        {r.contact && <span className="text-xs text-muted-foreground">{r.contact}</span>}
        {canEdit && (
          <span className="ml-auto flex gap-1">
            {r.status !== "accepted" && (
              <Button size="xs" onClick={accept}>
                <Check /> {t("lanx.reg.accept")}
              </Button>
            )}
            {r.status !== "waitlist" && (
              <Button size="xs" variant="outline" onClick={() => setStatus.mutate("waitlist")}>
                <Clock /> {t("lanx.reg.status.waitlist")}
              </Button>
            )}
            {r.status !== "rejected" && (
              <Button size="xs" variant="outline" onClick={() => setStatus.mutate("rejected")}>
                <X /> {t("lanx.reg.reject")}
              </Button>
            )}
            <Button size="icon-xs" variant="ghost" aria-label={t("common.remove")} onClick={() => del.mutate()}>
              <Trash2 />
            </Button>
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{r.players.map((p) => p.name || "?").join(", ") || t("lanx.reg.noPlayers")}</p>
      {r.issues.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {r.issues.map((i, n) => (
            <li key={n}>
              <Badge variant="outline" className="gap-1 border-dashed">
                <AlertTriangle className="size-3" /> {t(`lanx.reg.issue.${i.code}`)} · {i.detail}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
