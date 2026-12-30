import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Megaphone, Radio, RotateCcw, SlidersHorizontal } from "lucide-react";
import { BUILTIN_PRESETS } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { presetName } from "@/lib/i18n-data";

export function LanBulkCard({ eventId }: { eventId: number }) {
  const canOperate = useCan("lan.run");
  const canType = useCan("console.use");
  const [cmd, setCmd] = useState("");
  const [preset, setPreset] = useState("practice");
  const { t: tr, tp, tx } = useT();
  const bulk = useMutation({
    mutationFn: (b: Parameters<typeof api.lanBulk>[1]) => api.lanBulk(eventId, b),
    onSuccess: (r) => {
      const failed = r.results.filter((x) => !x.ok).length;
      if (failed) toast.warning(tr("lan.bulkPartial", { ok: r.results.length - failed, failed }));
      else toast.success(tp("lan.bulkDone", r.results.length));
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{tr("lan.bulkTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex gap-2">
          <Input value={cmd} onChange={(x) => setCmd(x.target.value)} placeholder={tr("lan.commandOrMessage")} className="font-mono" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!canOperate || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "say", command: cmd })}>
            <Megaphone /> {tr("lan.say")}
          </Button>
          <Button size="sm" variant="secondary" disabled={!canOperate || !canType || !cmd || bulk.isPending} onClick={() => bulk.mutate({ action: "command", command: cmd })}>
            {tr("lan.runCommand")}
          </Button>
          <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "restart" })}>
            <RotateCcw /> {tr("lan.restartGames")}
          </Button>
          <Button size="sm" variant="outline" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "logs-on" })}>
            <Radio /> {tr("lan.logsOn")}
          </Button>
        </div>
        <div className="flex gap-2">
          <Select value={preset} onValueChange={setPreset}>
            <SelectTrigger className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BUILTIN_PRESETS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {presetName(tx, p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" className="h-8" disabled={!canOperate || bulk.isPending} onClick={() => bulk.mutate({ action: "preset", presetId: preset })}>
            <SlidersHorizontal /> {tr("lan.apply")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

