import { useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, CircleSlash, Globe, Radio, Shield } from "lucide-react";
import { AppearanceCard } from "@/features/settings/appearance-card";
import { WebhooksCard } from "@/features/settings/webhooks-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

export function SettingsPage() {
  const canManage = useCan("settings.manage");
  const q = useQuery({ queryKey: ["integrations"], queryFn: api.integrations, enabled: canManage });
  const i = q.data;
  const { t } = useT();
  const State = ({ on }: { on: boolean }) =>
    on ? (
      <span className="flex items-center gap-1 text-sm text-emerald-500">
        <CheckCircle2 className="size-4" /> {t("common.on")}
      </span>
    ) : (
      <span className="flex items-center gap-1 text-sm text-muted-foreground">
        <CircleSlash className="size-4" /> {t("common.off")}
      </span>
    );

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.settings")}</h1>
        {canManage && <p className="text-sm text-muted-foreground">{t("settings.subtitle")}</p>}
      </div>
      <AppearanceCard />
      {canManage && (
        <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <Radio className="size-4" /> {t("settings.logReceiver")}
            </span>
            <State on={!!i?.logReceiver.udp} />
          </CardTitle>
          <CardDescription>{t("settings.logReceiverDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <Row label={t("settings.listeningOn")} value={i?.logReceiver.udp || t("settings.logDisabled")} />
          <Row label={t("settings.sendTo")} value={i?.logReceiver.publicAddress || "—"} />
          <p className="text-xs text-muted-foreground">
            {t("settings.logHelp")}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <Shield className="size-4" /> Steam Web API
            </span>
            <State on={!!i?.steam} />
          </CardTitle>
          <CardDescription>{t("settings.steamDescription")}</CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <Globe className="size-4" /> {t("settings.geoip")}
            </span>
            <State on={!!i?.geoip} />
          </CardTitle>
          <CardDescription>
            {t("settings.geoipDescription")}
          </CardDescription>
        </CardHeader>
      </Card>
      <WebhooksCard />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="size-4" /> {t("settings.metrics")}
          </CardTitle>
          <CardDescription>
            {t("settings.metricsBefore")} <span className="font-mono">/metrics</span> {t("settings.metricsWith")}{" "}
            <span className="font-mono">Authorization: Bearer &lt;token&gt;</span>{t("settings.metricsAfter")}
          </CardDescription>
        </CardHeader>
      </Card>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}
