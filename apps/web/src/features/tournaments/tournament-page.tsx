import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Play, Plus, RotateCcw, Settings, Shuffle, Trash2, Trophy } from "lucide-react";
import { champion, type TournamentMatch, type TournamentTeam } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { GameBadge } from "@/components/shared/server-bits";
import { Bracket } from "@/features/tournaments/bracket";
import { FORMAT_LABEL, TournamentFormDialog } from "@/features/tournaments/tournament-form";
import { TournamentMatchDialog } from "@/features/tournaments/tournament-match-dialog";
import { api, type TournamentInput } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { matchLabel } from "@/lib/i18n-data";

export function TournamentPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isAdmin = useCan("admin");
  const q = useQuery({ queryKey: ["tournament", id], queryFn: () => api.tournament(id) });
  const [openId, setOpenId] = useState<string | null>(null);
  const { t: tr, tp, tx } = useT();
  const t = q.data;
  const err = (e: unknown) => toast.error((e as Error).message);
  const start = useMutation({ mutationFn: () => api.startTournament(id), onSuccess: (r) => qc.setQueryData(["tournament", id], r), onError: err });
  const reset = useMutation({ mutationFn: () => api.resetTournament(id), onSuccess: (r) => qc.setQueryData(["tournament", id], r), onError: err });
  const del = useMutation({ mutationFn: () => api.deleteTournament(id), onSuccess: () => navigate("/tournaments"), onError: err });

  if (!t) return <Skeleton className="mx-auto h-40 max-w-7xl rounded-xl" />;
  const champ = t.data ? champion(t.data) : null;
  const open: TournamentMatch | null = t.data?.matches.find((m) => m.id === openId) ?? null;
  const live = t.data?.matches.filter((m) => m.status === "live") ?? [];
  const ready = t.data?.matches.filter((m) => m.status === "ready") ?? [];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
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
        {isAdmin && (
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

      {champ && (
        <Card className="border-amber-500/40 bg-amber-500/5 py-4">
          <CardContent className="flex items-center gap-3 px-5 text-lg">
            <Trophy className="size-6 text-amber-600 dark:text-amber-400" /> {tr("tournament.champion")} <span className="font-semibold">{t.teams.find((x) => x.id === champ)?.name}</span>
          </CardContent>
        </Card>
      )}

      {t.data && (live.length > 0 || ready.length > 0) && (
        <Card className="py-4">
          <CardContent className="flex flex-wrap items-center gap-2 px-5 text-sm">
            <span className="text-muted-foreground">{tr("tournament.upNext")}</span>
            {[...live, ...ready].slice(0, 8).map((m) => (
              <Button key={m.id} size="sm" variant={m.status === "live" ? "default" : "outline"} onClick={() => setOpenId(m.id)}>
                {m.status === "live" && <span className="size-1.5 rounded-full bg-emerald-300" />}
                {matchLabel(tx, m.label)}{tr("users.helpSeparator")}
                {t.teams.find((x) => x.id === m.slots[0].teamId)?.name} {tr("common.vs")} {t.teams.find((x) => x.id === m.slots[1].teamId)?.name}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={t.data ? "bracket" : "teams"}>
        <TabsList>
          <TabsTrigger value="bracket" disabled={!t.data}>
            {tr("tournament.bracketTab")}
          </TabsTrigger>
          <TabsTrigger value="teams">{tr("tournament.teamsTab", { n: t.teams.length })}</TabsTrigger>
        </TabsList>
        <TabsContent value="bracket" className="mt-3">
          {t.data ? <Bracket t={t} onOpen={(m) => setOpenId(m.id)} /> : null}
        </TabsContent>
        <TabsContent value="teams" className="mt-3">
          <TeamsEditor key={t.updatedAt} tournamentId={t.id} input={{ name: t.name, game: t.game, format: t.format, teams: t.teams, options: t.options, settings: t.settings, lanEventId: t.lanEventId }} locked={t.status !== "draft" || !isAdmin} />
        </TabsContent>
      </Tabs>

      <TournamentMatchDialog t={t} match={open} onClose={() => setOpenId(null)} />
    </div>
  );
}

function TeamsEditor({ tournamentId, input, locked }: { tournamentId: number; input: TournamentInput; locked: boolean }) {
  const qc = useQueryClient();
  const [teams, setTeams] = useState<TournamentTeam[]>(input.teams);
  const [bulk, setBulk] = useState("");
  const { t } = useT();
  useEffect(() => setTeams(input.teams), [input.teams]);
  const nextId = () => `t${Math.max(0, ...teams.map((x) => Number(x.id.replace(/\D/g, "")) || 0)) + 1}`;
  const save = useMutation({
    mutationFn: () => api.updateTournament(tournamentId, { ...input, teams: teams.map((x, i) => ({ ...x, seed: i + 1 })) }),
    onSuccess: (r) => {
      qc.setQueryData(["tournament", tournamentId], r);
      toast.success(t("tournament.teamsSaved"));
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const addBulk = () => {
    let n = Math.max(0, ...teams.map((x) => Number(x.id.replace(/\D/g, "")) || 0));
    const added = bulk
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [name, players = ""] = l.split(/[;:]/);
        n++;
        return { id: `t${n}`, name: name!.trim().slice(0, 32), seed: 0, players: players.split(",").map((p) => p.trim()).filter(Boolean).slice(0, 10).map((p) => ({ name: p.slice(0, 32) })) };
      });
    setTeams([...teams, ...added]);
    setBulk("");
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= teams.length) return;
    const next = [...teams];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setTeams(next);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">{t("tournament.seed")}</TableHead>
              <TableHead>{t("bracket.team")}</TableHead>
              <TableHead className="w-24">{t("tournament.tag")}</TableHead>
              <TableHead>{t("tournament.playersCsv")}</TableHead>
              {!locked && <TableHead className="w-28" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map((tm, i) => (
              <TableRow key={tm.id}>
                <TableCell className="font-mono">{i + 1}</TableCell>
                <TableCell>
                  <Input className="h-8" disabled={locked} value={tm.name} maxLength={32} onChange={(e) => setTeams(teams.map((x) => (x.id === tm.id ? { ...x, name: e.target.value } : x)))} />
                </TableCell>
                <TableCell>
                  <Input className="h-8" disabled={locked} value={tm.tag ?? ""} maxLength={8} onChange={(e) => setTeams(teams.map((x) => (x.id === tm.id ? { ...x, tag: e.target.value } : x)))} />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8"
                    disabled={locked}
                    value={tm.players.map((p) => p.name).join(", ")}
                    onChange={(e) => setTeams(teams.map((x) => (x.id === tm.id ? { ...x, players: e.target.value.split(",").map((p) => p.trim()).filter(Boolean).slice(0, 10).map((p) => ({ name: p.slice(0, 32) })) } : x)))}
                  />
                </TableCell>
                {!locked && (
                  <TableCell className="flex gap-1">
                    <Button size="icon-xs" variant="ghost" onClick={() => move(i, -1)} aria-label={t("tournament.seedUp")}>
                      ↑
                    </Button>
                    <Button size="icon-xs" variant="ghost" onClick={() => move(i, 1)} aria-label={t("tournament.seedDown")}>
                      ↓
                    </Button>
                    <Button size="icon-xs" variant="ghost" onClick={() => setTeams(teams.filter((x) => x.id !== tm.id))} aria-label={t("common.remove")}>
                      <Trash2 />
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {teams.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  {t("tournament.noTeam")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {!locked && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("tournament.addTeams")}</CardTitle>
            <CardDescription className="text-xs">{t("tournament.addTeamsHelp")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Textarea rows={6} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={"Vitality; ZywOo, apEX, ropz, flameZ, mezii\nNaVi; b1t, iM, Aleksib, jL, w0nderful"} />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={addBulk} disabled={!bulk.trim()}>
                <Plus /> {t("tournament.add")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setTeams([...teams, { id: nextId(), name: `Team ${teams.length + 1}`, seed: 0, players: [] }])}>
                <Plus /> {t("tournament.emptyTeam")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setTeams([...teams].sort(() => Math.random() - 0.5))}>
                <Shuffle /> {t("tournament.randomSeeds")}
              </Button>
            </div>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {t("tournament.saveTeams")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
