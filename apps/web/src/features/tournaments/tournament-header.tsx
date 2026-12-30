import type { TournamentRecord } from "@rcon/shared";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Play, RotateCcw, Settings, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GameBadge } from "@/components/shared/server-bits";
import { FORMAT_LABEL } from "@/features/tournaments/tournament-form-utils";
import { TournamentFormDialog } from "@/features/tournaments/tournament-form";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function TournamentHeader({ t }: { t: TournamentRecord }) {
  const id = t.id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canManage = useCan("tournaments.manage");
  const { t: tr, tp } = useT();
  const err = (e: unknown) => toast.error((e as Error).message);
  const start = useMutation({ mutationFn: () => api.startTournament(id), onSuccess: (r) => qc.setQueryData(["tournament", id], r), onError: err });
  const reset = useMutation({ mutationFn: () => api.resetTournament(id), onSuccess: (r) => qc.setQueryData(["tournament", id], r), onError: err });
  const del = useMutation({ mutationFn: () => api.deleteTournament(id), onSuccess: () => navigate("/tournaments"), onError: err });
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{t.name}</h1>
          <GameBadge game={t.game} />
          <Badge variant={t.status === "running" ? "default" : "outline"}>{tr(`tournaments.status.${t.status}`)}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {tr(FORMAT_LABEL[t.format])} · BO{t.options.bestOf}
          {t.options.finalBestOf && t.options.finalBestOf !== t.options.bestOf ? ` ${tr("tournament.finalBo", { n: t.options.finalBestOf })}` : ""} · {tp("tournaments.teamCount", t.teams.length)} ·{" "}
          {tr("tournament.configLabel", { id: t.settings.presetId })}
          {t.lanEventId && (
            <>
              {" · "}
              <Link to={`/lan/${t.lanEventId}`} className="hover:underline">
                {tr("tournaments.lanEvent")}
              </Link>
            </>
          )}
        </p>
      </div>
      {canManage && (
        <div className="flex gap-2">
          <TournamentFormDialog
            tournament={t}
            trigger={
              <Button variant="outline">
                <Settings /> {tr("nav.settings")}
              </Button>
            }
          />
          {t.status === "draft" ? (
            <Button onClick={() => start.mutate()} disabled={start.isPending || t.teams.length < 2}>
              {start.isPending ? <Loader2 className="animate-spin" /> : <Play />} {tr("tournament.generate")}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => confirm(tr("tournament.resetConfirm")) && reset.mutate()}>
              <RotateCcw /> {tr("tournament.reset")}
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label={tr("tournament.delete")} onClick={() => confirm(tr("tournament.deleteConfirm", { name: t.name })) && del.mutate()}>
            <Trash2 />
          </Button>
        </div>
      )}
    </div>
  );
}
