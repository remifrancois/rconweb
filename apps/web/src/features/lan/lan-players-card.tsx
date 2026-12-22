import type { LanPlayer } from "@rcon/shared";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2, Upload, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function LanPlayersCard({ eventId: id, players }: { eventId: number; players: LanPlayer[] | undefined }) {
  const canOperate = useCan("operator");
  const qc = useQueryClient();
  const [csv, setCsv] = useState("");
  const [filter, setFilter] = useState("");
  const err = (e: unknown) => toast.error((e as Error).message);
  const { t: tr, tp } = useT();

  const refreshPlayers = () => void qc.invalidateQueries({ queryKey: ["lan-players", id] });
  const checkIn = useMutation({ mutationFn: (p: { id: number; on: boolean }) => api.checkIn(p.id, p.on), onSuccess: refreshPlayers, onError: err });
  const removePlayer = useMutation({ mutationFn: (pid: number) => api.deleteLanPlayer(pid), onSuccess: refreshPlayers, onError: err });
  const importCsv = useMutation({
    mutationFn: () => {
      const rows = csv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^name[,;]/i.test(l))
        .map((l) => {
          const [name = "", steamId = "", team = "", seat = ""] = l.split(/[,;\t]/).map((x) => x.trim());
          return { name: name.slice(0, 32), steamId: steamId || null, team: team.slice(0, 32), seat: seat.slice(0, 16) };
        })
        .filter((p) => p.name);
      return api.addLanPlayers(id, rows);
    },
    onSuccess: (r) => {
      toast.success(tp("lan.playersAdded", r.added));
      setCsv("");
      refreshPlayers();
    },
    onError: err,
  });
  const list = (players ?? []).filter((p) => !filter || `${p.name} ${p.team} ${p.seat} ${p.steamId ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const checked = (players ?? []).filter((p) => p.checkedInAt).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <UserCheck className="size-4" /> {tr("lan.playersCheckedIn", { n: checked, total: players?.length ?? 0 })}
          </span>
          <Input className="h-8 w-56" placeholder={tr("lan.search")} value={filter} onChange={(x) => setFilter(x.target.value)} />
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">{tr("lan.in")}</TableHead>
                <TableHead>{tr("servers.name")}</TableHead>
                <TableHead>{tr("bracket.team")}</TableHead>
                <TableHead>{tr("lan.seat")}</TableHead>
                <TableHead>SteamID</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Checkbox checked={!!p.checkedInAt} disabled={!canOperate} onCheckedChange={(v) => checkIn.mutate({ id: p.id, on: v === true })} aria-label={tr("lan.checkIn", { name: p.name })} />
                  </TableCell>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell>{p.team || "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{p.seat || "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{p.steamId ?? "—"}</TableCell>
                  <TableCell>
                    {canOperate && (
                      <Button size="icon-xs" variant="ghost" aria-label={tr("common.remove")} onClick={() => removePlayer.mutate(p.id)}>
                        <Trash2 />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {list.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    {tr("lan.noPlayers")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {canOperate && (
          <div className="grid content-start gap-2">
            <Label>{tr("lan.importCsv")}</Label>
            <Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(x) => setCsv(x.target.value)} placeholder={"name,steamid,team,seat\nZywOo,STEAM_1:0:123,Vitality,A1"} />
            <Button size="sm" variant="secondary" disabled={!csv.trim() || importCsv.isPending} onClick={() => importCsv.mutate()}>
              <Upload /> {tr("lan.import")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

