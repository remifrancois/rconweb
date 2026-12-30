import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { type LanEvent } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ServerPicker } from "@/components/shared/server-picker";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

type Draft = Omit<LanEvent, "id" | "createdAt">;

const toLocal = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");

const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function LanDialog({ event, trigger, defaultOpen = false, onSaved }: { event?: LanEvent; trigger: ReactNode; defaultOpen?: boolean; onSaved?: (e: LanEvent) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(defaultOpen);
  const [d, setD] = useState<Draft>({ name: "", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [] });
  const { t } = useT();
  useEffect(() => {
    if (open) setD(event ? { name: event.name, venue: event.venue, startsAt: event.startsAt, endsAt: event.endsAt, notes: event.notes, serverIds: event.serverIds } : { name: "", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [] });
  }, [open, event]);
  const save = useMutation({
    mutationFn: () => (event ? api.updateLan(event.id, d) : api.createLan(d)),
    onSuccess: (e) => {
      void qc.invalidateQueries({ queryKey: ["lan-events"] });
      qc.setQueryData(["lan", e.id], e);
      setOpen(false);
      onSaved?.(e);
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
            <DialogTitle>{event ? t("lan.edit") : t("lan.newTitle")}</DialogTitle>
            <DialogDescription>{t("lan.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="lname">{t("servers.name")}</Label>
              <Input id="lname" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} required maxLength={80} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lvenue">{t("lan.venue")}</Label>
              <Input id="lvenue" value={d.venue} onChange={(e) => setD({ ...d, venue: e.target.value })} maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lstart">{t("lan.starts")}</Label>
              <Input id="lstart" type="datetime-local" value={toLocal(d.startsAt)} onChange={(e) => setD({ ...d, startsAt: fromLocal(e.target.value) })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lend">{t("lan.ends")}</Label>
              <Input id="lend" type="datetime-local" value={toLocal(d.endsAt)} onChange={(e) => setD({ ...d, endsAt: fromLocal(e.target.value) })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{t("common.servers")}</Label>
            <ServerPicker value={d.serverIds} onChange={(serverIds) => setD({ ...d, serverIds })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lnotes">{t("servers.notes")}</Label>
            <Textarea id="lnotes" rows={3} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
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
