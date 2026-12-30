import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Crosshair, Flame, Hand, Loader2, MessageCircle, MicOff, PenLine, Radar, Skull, UserX, Vote, VolumeX, Volume2, MessageSquareOff, Mic, MessageSquare } from "lucide-react";
import { GAMES, type Player, type PlayerAction } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ServerView } from "@/lib/api";
import { useT, type TKey } from "@/lib/i18n";

type Meta = { label: TKey; icon: typeof Ban; danger?: boolean; duration?: boolean; reason?: boolean; damage?: boolean; seconds?: boolean; message?: boolean; newName?: boolean };

export const ACTION_META: Record<PlayerAction, Meta> = {
  kick: { label: "players.action.kick", icon: UserX, reason: true },
  ban: { label: "players.action.ban", icon: Ban, danger: true, duration: true, reason: true },
  banip: { label: "players.action.banip", icon: Ban, danger: true, duration: true, reason: true },
  mute: { label: "players.action.mute", icon: MicOff, duration: true, reason: true },
  unmute: { label: "players.action.unmute", icon: Mic },
  gag: { label: "players.action.gag", icon: MessageSquareOff, duration: true, reason: true },
  ungag: { label: "players.action.ungag", icon: MessageSquare },
  silence: { label: "players.action.silence", icon: VolumeX },
  unsilence: { label: "players.action.unsilence", icon: Volume2 },
  slay: { label: "players.action.slay", icon: Skull, danger: true },
  slap: { label: "players.action.slap", icon: Hand, damage: true },
  burn: { label: "players.action.burn", icon: Flame, danger: true, seconds: true },
  beacon: { label: "players.action.beacon", icon: Radar },
  rename: { label: "players.action.rename", icon: PenLine, newName: true },
  psay: { label: "players.action.psay", icon: MessageCircle, message: true },
  votekick: { label: "players.action.votekick", icon: Vote, reason: true },
  voteban: { label: "players.action.voteban", icon: Vote, reason: true },
  voteslay: { label: "players.action.voteslay", icon: Crosshair },
  voteburn: { label: "players.action.voteburn", icon: Flame },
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
  const permanentOnly = GAMES[server.game].permanentBansOnly;
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [damage, setDamage] = useState(0);
  const [seconds, setSeconds] = useState(10);
  const [message, setMessage] = useState("");
  const [newName, setNewName] = useState("");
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
        minutes: permanentOnly ? 0 : minutes,
        damage,
        seconds,
        message: message || undefined,
        newName: newName || undefined,
      });
    },
    onSuccess: (r) => {
      if (r.ok) toast.success(t("players.actionDone", { action: t(ACTION_META[pending!.action].label), name: pending!.player.name }));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
      onDone();
      onClose();
      setReason("");
      setMessage("");
      setNewName("");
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
          {meta.duration && permanentOnly && <p className="text-sm text-muted-foreground">{t("players.permanentOnly")}</p>}
          {meta.duration && !permanentOnly && (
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
          {meta.damage && (
            <div className="grid gap-2">
              <Label htmlFor="damage">{t("players.damage")}</Label>
              <div className="flex gap-2">
                <Input id="damage" type="number" min={0} max={100} value={damage} onChange={(e) => setDamage(Number(e.target.value))} />
                {[0, 5, 25, 50].map((d) => (
                  <Button key={d} type="button" variant="outline" size="sm" className="h-8" onClick={() => setDamage(d)}>
                    {d}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {meta.seconds && (
            <div className="grid gap-2">
              <Label htmlFor="seconds">{t("players.burnSeconds")}</Label>
              <Input id="seconds" type="number" min={1} max={120} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
            </div>
          )}
          {meta.message && (
            <div className="grid gap-2">
              <Label htmlFor="message">{t("players.message")}</Label>
              <Input id="message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={190} autoFocus />
            </div>
          )}
          {meta.newName && (
            <div className="grid gap-2">
              <Label htmlFor="newName">{t("players.newName")}</Label>
              <Input id="newName" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={32} autoFocus />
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

