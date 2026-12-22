import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Shuffle, Trash2 } from "lucide-react";
import { type TournamentTeam } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, type TournamentInput } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function TeamsEditor({ tournamentId, input, locked }: { tournamentId: number; input: TournamentInput; locked: boolean }) {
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
