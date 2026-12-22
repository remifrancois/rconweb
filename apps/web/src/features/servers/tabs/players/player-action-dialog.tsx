import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Loader2, MicOff, UserX, MessageSquareOff, Mic, MessageSquare } from "lucide-react";
import { type Player, type PlayerAction } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ServerView } from "@/lib/api";
import { useT, type TKey } from "@/lib/i18n";

export const ACTION_META: Record<PlayerAction, { label: TKey; icon: typeof Ban; danger?: boolean; duration?: boolean; reason?: boolean }> = {
  kick: { label: "players.action.kick", icon: UserX, reason: true },
  ban: { label: "players.action.ban", icon: Ban, danger: true, duration: true, reason: true },
  banip: { label: "players.action.banip", icon: Ban, danger: true, duration: true, reason: true },
  mute: { label: "players.action.mute", icon: MicOff, duration: true, reason: true },
  unmute: { label: "players.action.unmute", icon: Mic },
  gag: { label: "players.action.gag", icon: MessageSquareOff, duration: true, reason: true },
  ungag: { label: "players.action.ungag", icon: MessageSquare },
};

export function PlayerActionDialog({
  server,
  pending,
  onClose,
  onDone,
}: {
  server: ServerView;
  pending: { player: Player; action: PlayerAction } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(30);
  const { t } = useT();
  const run = useMutation({
    mutationFn: () => {
      const p = pending!.player;
      return api.playerAction(server.id, {
        action: pending!.action,
        userId: p.userId ?? undefined,
        name: p.name,
        ip: p.ip && p.ip !== "loopback" ? p.ip : undefined,
        steamId: p.steamId ?? undefined,
        reason: reason || undefined,
        minutes,
      });
    },
    onSuccess: (r) => {
      if (r.ok) toast.success(t("players.actionDone", { action: t(ACTION_META[pending!.action].label), name: pending!.player.name }));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
      onDone();
      onClose();
      setReason("");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (!pending) return null;
  const meta = ACTION_META[pending.action];

  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t(meta.label)} {pending.player.name}
          </DialogTitle>
          <DialogDescription>
            {t("players.userId", { id: pending.player.userId ?? "" })}
            {pending.player.steamId && ` · ${pending.player.steamId}`}
            {pending.player.ip && ` · ${pending.player.ip}`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {meta.duration && (
            <div className="grid gap-2">
              <Label htmlFor="minutes">{t("players.duration")}</Label>
              <div className="flex gap-2">
                <Input id="minutes" type="number" min={0} max={525600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
                {[5, 30, 1440, 0].map((m) => (
                  <Button key={m} type="button" variant="outline" size="sm" className="h-8" onClick={() => setMinutes(m)}>
                    {m === 0 ? t("players.perm") : m >= 1440 ? t("players.days", { n: m / 1440 }) : t("players.minutes", { n: m })}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {meta.reason && (
            <div className="grid gap-2">
              <Label htmlFor="reason">{t("players.reason")}</Label>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("players.reasonPlaceholder")} maxLength={100} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant={meta.danger ? "destructive" : "default"} onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending && <Loader2 className="animate-spin" />}
            {t(meta.label)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

