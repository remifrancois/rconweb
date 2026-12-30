import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock, LockOpen, Medal, Trophy } from "lucide-react";
import type { LanMvp } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

function Mvp({ label, m }: { label: string; m: LanMvp | null }) {
  const { t } = useT();
  if (!m) return null;
  return (
    <div className="rounded-lg border p-3 text-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold">
        {m.name} {m.team && <span className="font-normal text-muted-foreground">· {m.team}</span>}
      </div>
      <div className="font-mono text-xs">{t("lanx.results.line", { k: m.kills, d: m.deaths, hs: m.headshots, rounds: m.rounds })}</div>
    </div>
  );
}

export function ResultsCard({ eventId, closed }: { eventId: number; closed: boolean }) {
  const { t, formatDateTime } = useT();
  const canManage = useCan("lan.manage");
  const canBaseline = useCan("lan.run") && !closed;
  const refresh = useRefresh(eventId);
  const q = useQuery({ queryKey: ["lan-results", eventId], queryFn: () => lanApi.results(eventId) });
  const done = () => refresh("lan-results", "lan-settings", "lan", "lan-screen");
  const close = useMutation({ mutationFn: () => lanApi.closeEvent(eventId), onSuccess: done, onError });
  const reopen = useMutation({ mutationFn: () => lanApi.reopenEvent(eventId), onSuccess: done, onError });
  const baseline = useMutation({
    mutationFn: () => lanApi.captureBaseline(eventId),
    onSuccess: (r) => {
      toast.success(t("lanx.results.baselineDone", { n: r.players }));
      done();
    },
    onError,
  });
  const r = q.data;
  if (!r) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2">
            <Trophy className="size-4" /> {t("lanx.results.title")}
            {r.frozenAt && <Badge variant="secondary">{t("lanx.results.frozen", { date: formatDateTime(r.frozenAt, { dateStyle: "short", timeStyle: "short" }) })}</Badge>}
          </span>
          <span className="flex gap-2">
            {canBaseline && (
              <Button size="sm" variant="outline" onClick={() => baseline.mutate()}>
                {t("lanx.results.baseline")}
              </Button>
            )}
            {canManage &&
              (closed ? (
                <Button size="sm" variant="outline" onClick={() => reopen.mutate()}>
                  <LockOpen /> {t("lanx.results.reopen")}
                </Button>
              ) : (
                <Button size="sm" onClick={() => confirm(t("lanx.results.closeConfirm")) && close.mutate()}>
                  <Lock /> {t("lanx.results.close")}
                </Button>
              ))}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-xs text-muted-foreground">{r.basis === "delta" ? t("lanx.results.basisDelta") : t("lanx.results.basisLifetime")}</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Mvp label={t("lanx.results.mvp")} m={r.eventMvp} />
          <Mvp label={t("lanx.results.bestKd")} m={r.bestKd} />
          <Mvp label={t("lanx.results.bestHs")} m={r.bestHs} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {r.tournaments.map((tr) => (
            <div key={tr.tournamentId} className="rounded-lg border p-3 text-sm">
              <div className="mb-1 font-semibold">{tr.name}</div>
              {tr.podium.length ? (
                <ol className="grid gap-0.5">
                  {tr.podium.map((p) => (
                    <li key={p.place} className="flex items-center gap-2">
                      <Medal className="size-4" /> {p.place}. {p.team}
                    </li>
                  ))}
                </ol>
              ) : (
                <span className="text-muted-foreground">{t("lanx.results.notFinished")}</span>
              )}
              {tr.mvp && <div className="mt-2 text-xs text-muted-foreground">{t("lanx.results.tournamentMvp", { name: tr.mvp.name })}</div>}
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("lanx.results.demos")}</div>
          {r.demos.length ? (
            <ul className="grid gap-0.5 font-mono text-xs">
              {r.demos.map((d) => (
                <li key={d.name}>{d.name}.dem</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("lanx.results.noDemos")}</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">{r.demoNote}</p>
        </div>
      </CardContent>
    </Card>
  );
}
