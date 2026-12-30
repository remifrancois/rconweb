import type { BuiltinPreset, PresetRecord } from "@rcon/shared";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { presetDescription, presetName } from "@/lib/i18n-data";

export function QuickModes({ server, matchPresets, otherPresets, saved }: {
  server: ServerView;
  matchPresets: BuiltinPreset[];
  otherPresets: BuiltinPreset[];
  saved: PresetRecord[];
}) {
  const canOperate = useCan("servers.control", "matches.run");
  const { t, tx } = useT();
  const apply = useMutation({
    mutationFn: (id: string) => api.applyPreset(server.id, id),
    onSuccess: (r) => (r.ok ? toast.success(t("match.presetApplied")) : toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"))),
    onError: (e) => toast.error((e as Error).message),
  });
  return (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base">
        <Zap className="size-4" /> {t("match.quickModes")}
      </CardTitle>
      <CardDescription>{t("match.quickModesDescription")}</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-2">
      {[...matchPresets, ...otherPresets].map((p) => (
        <Button key={p.id} variant="outline" className="h-auto justify-start py-2 text-left" disabled={!canOperate || apply.isPending} onClick={() => apply.mutate(p.id)}>
          <div className="grid">
            <span>{presetName(tx, p)}</span>
            <span className="text-xs font-normal whitespace-normal text-muted-foreground">{presetDescription(tx, p)}</span>
          </div>
        </Button>
      ))}
      {saved.map((p) => (
        <Button key={p.id} variant="outline" className="justify-start" disabled={!canOperate || apply.isPending} onClick={() => apply.mutate(`db:${p.id}`)}>
          {p.name}
        </Button>
      ))}
    </CardContent>
  </Card>
  );
}

