import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { GAMES, type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { err } from "@/features/tournaments/match-dialog/utils";

export function ResultView({ t, m, teamName, score, setScore, refresh }: {
  t: TournamentRecord;
  m: TournamentMatch;
  teamName: (id: string | null) => string;
  score: { map: string; score1: number; score2: number };
  setScore: (s: { map: string; score1: number; score2: number }) => void;
  refresh: (r: TournamentRecord) => void;
}) {
  const canOperate = useCan("tournaments.run");
  const { t: tr } = useT();
  const [s1, s2] = m.slots;
  const record = useMutation({ mutationFn: () => api.mapResult(t.id, m.id, score), onSuccess: (r) => (refresh(r), toast.success(tr("tmatch.resultSaved"))), onError: err });
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">{tr("tmatch.resultTitle")}</h3>
      <p className="text-xs text-muted-foreground">
        {!GAMES[t.game].caps.tournamentLaunch ? tr("tmatch.resultHelpManual") : t.settings.autoAdvance ? tr("tmatch.resultHelp") : tr("tmatch.resultHelpNoAuto")}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {GAMES[t.game].caps.maps ? (
          <div className="grid gap-1.5">
            <Label className="text-xs">{tr("servers.map")}</Label>
            <Input className="w-36" value={score.map} onChange={(e) => setScore({ ...score, map: e.target.value })} />
          </div>
        ) : (
          <div className="grid gap-1.5">
            <Label className="text-xs">{tr("tmatch.game")}</Label>
            <Input className="w-28" value={score.map} onChange={(e) => setScore({ ...score, map: e.target.value })} />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label className="text-xs">{teamName(s1.teamId)}</Label>
          <Input className="w-20" type="number" min={0} value={score.score1} onChange={(e) => setScore({ ...score, score1: Number(e.target.value) })} />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">{teamName(s2.teamId)}</Label>
          <Input className="w-20" type="number" min={0} value={score.score2} onChange={(e) => setScore({ ...score, score2: Number(e.target.value) })} />
        </div>
        <Button variant="secondary" disabled={!canOperate || !score.map || record.isPending} onClick={() => record.mutate()}>
          <Save /> {tr("tmatch.saveResult")}
        </Button>
      </div>
    </section>
  );
}

