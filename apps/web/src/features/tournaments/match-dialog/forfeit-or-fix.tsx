import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban } from "lucide-react";
import { type TournamentMatch, type TournamentRecord } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function ForfeitOrFix({ t, match, onSaved }: { t: TournamentRecord; match: TournamentMatch; onSaved: (r: TournamentRecord) => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(match.maps.map((x) => ({ ...x })));
  const { t: tr } = useT();
  const fix = useMutation({
    mutationFn: () =>
      api.seriesResult(
        t.id,
        match.id,
        rows.map((r) => ({ ...r, winnerId: r.score1 > r.score2 ? match.slots[0].teamId : r.score2 > r.score1 ? match.slots[1].teamId : null })),
      ),
    onSuccess: (r) => {
      onSaved(r);
      toast.success(tr("tmatch.corrected"));
      setOpen(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!open)
    return (
      <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setOpen(true)}>
        <Ban /> {tr("tmatch.correct")}
      </Button>
    );
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <Input className="w-36" value={r.map} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, map: e.target.value } : x)))} />
          <Input className="w-20" type="number" value={r.score1} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, score1: Number(e.target.value) } : x)))} />
          <Input className="w-20" type="number" value={r.score2} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, score2: Number(e.target.value) } : x)))} />
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => setRows([...rows, { map: "forfeit", score1: 0, score2: 0, winnerId: null }])}>
          {tr("tmatch.addMap")}
        </Button>
        <Button size="sm" onClick={() => fix.mutate()} disabled={fix.isPending}>
          {tr("tmatch.saveCorrection")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{tr("tmatch.correctHelp")}</p>
    </div>
  );
}

