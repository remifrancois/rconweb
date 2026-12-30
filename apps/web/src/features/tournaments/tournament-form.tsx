import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { BUILTIN_PRESETS, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { api, type TournamentInput } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { blank, type SetOption, type SetSetting } from "@/features/tournaments/tournament-form-utils";
import { TournamentFormatFields } from "@/features/tournaments/tournament-format-fields";
import { TournamentRunFields } from "@/features/tournaments/tournament-run-fields";

export function TournamentFormDialog({ tournament, trigger, defaultOpen = false, onSaved }: { tournament?: TournamentRecord; trigger: ReactNode; defaultOpen?: boolean; onSaved?: (t: TournamentRecord) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(defaultOpen);
  const [f, setF] = useState<TournamentInput>(blank);
  const presets = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const lans = useQuery({ queryKey: ["lan-events"], queryFn: api.lanEvents });
  const locked = !!tournament && tournament.status !== "draft";
  const { t: tr } = useT();

  useEffect(() => {
    if (open) setF(tournament ? { name: tournament.name, game: tournament.game, format: tournament.format, teams: tournament.teams, options: tournament.options, settings: tournament.settings, lanEventId: tournament.lanEventId } : blank());
  }, [open, tournament]);

  const save = useMutation({
    mutationFn: () => (tournament ? api.updateTournament(tournament.id, f) : api.createTournament(f)),
    onSuccess: (t) => {
      toast.success(tr("tournaments.saved"));
      void qc.invalidateQueries({ queryKey: ["tournaments"] });
      void qc.invalidateQueries({ queryKey: ["tournament", t.id] });
      setOpen(false);
      onSaved?.(t);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const opt: SetOption = (k, v) => setF((x) => ({ ...x, options: { ...x.options, [k]: v } }));
  const set: SetSetting = (k, v) => setF((x) => ({ ...x, settings: { ...x.settings, [k]: v } }));
  const matchPresets = BUILTIN_PRESETS.filter((p) => p.kind === "match" && p.lines[f.game]);
  const saved = (presets.data?.saved ?? []).filter((p) => p.game === f.game);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{tournament ? tr("tournaments.settings") : tr("tournaments.new")}</DialogTitle>
            <DialogDescription>{locked ? tr("tournaments.locked") : tr("tournaments.addTeamsNext")}</DialogDescription>
          </DialogHeader>
          <TournamentFormatFields f={f} setF={setF} opt={opt} locked={locked} />
          <TournamentRunFields f={f} setF={setF} set={set} matchPresets={matchPresets} saved={saved} lans={lans.data} />
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {tournament ? tr("common.save") : tr("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
