import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Settings2 } from "lucide-react";
import type { LanSettingsInput } from "@rcon/shared";
import { Markdown } from "@/components/shared/markdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

const num = (v: string, min: number, max: number, fallback: number) => Math.max(min, Math.min(max, Number(v) || fallback));

/** Rules text, room plan size, team size limits and auto-publish. Admins edit; everyone else reads the rules. */
export function SettingsCard({ eventId, closed }: { eventId: number; closed: boolean }) {
  const { t } = useT();
  const canManage = useCan("lan.manage") && !closed;
  const refresh = useRefresh(eventId);
  const q = useQuery({ queryKey: ["lan-settings", eventId], queryFn: () => lanApi.settings(eventId) });
  const [d, setD] = useState<LanSettingsInput | null>(null);
  useEffect(() => {
    const s = q.data;
    if (s) setD({ rules: s.rules, seatRows: s.seatRows, seatCols: s.seatCols, teamMin: s.teamMin, teamMax: s.teamMax, autoPublishMin: s.autoPublishMin });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => lanApi.saveSettings(eventId, d!),
    onSuccess: () => {
      toast.success(t("lanx.settings.saved"));
      refresh("lan-settings", "lan-screen");
    },
    onError,
  });
  if (!d) return null;
  const field = (id: string, label: string, key: Exclude<keyof LanSettingsInput, "rules">, min: number, max: number) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" min={min} max={max} disabled={!canManage} value={d[key]} onChange={(e) => setD({ ...d, [key]: num(e.target.value, min, max, d[key]) })} />
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Settings2 className="size-4" /> {t("lanx.settings.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-5">
          {field("srows", t("lanx.settings.rows"), "seatRows", 1, 26)}
          {field("scols", t("lanx.settings.cols"), "seatCols", 1, 40)}
          {field("smin", t("lanx.settings.teamMin"), "teamMin", 1, 20)}
          {field("smax", t("lanx.settings.teamMax"), "teamMax", 1, 20)}
          {field("sauto", t("lanx.settings.autoPublish"), "autoPublishMin", 0, 1440)}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="srules">{t("lanx.settings.rules")}</Label>
            <Textarea id="srules" rows={10} className="font-mono text-xs" disabled={!canManage} maxLength={20000} value={d.rules} onChange={(e) => setD({ ...d, rules: e.target.value })} />
            <p className="text-xs text-muted-foreground">{t("lanx.settings.markdownHint")}</p>
          </div>
          <div className="grid content-start gap-1.5">
            <Label>{t("lanx.settings.preview")}</Label>
            <div className="min-h-24 rounded-lg border p-3">{d.rules.trim() ? <Markdown text={d.rules} /> : <span className="text-sm text-muted-foreground">{t("lanx.settings.noRules")}</span>}</div>
          </div>
        </div>
        {canManage && (
          <div>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {t("common.save")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
