import { useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, CircleSlash, Globe, Radio, Shield } from "lucide-react";
import { WebhooksCard } from "@/components/webhooks-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export function SettingsPage() {
  const q = useQuery({ queryKey: ["integrations"], queryFn: api.integrations });
  const i = q.data;
  const State = ({ on }: { on: boolean }) =>
    on ? (
      <span className="flex items-center gap-1 text-sm text-emerald-500">
        <CheckCircle2 className="size-4" /> On
      </span>
    ) : (
      <span className="flex items-center gap-1 text-sm text-muted-foreground">
        <CircleSlash className="size-4" /> Off
      </span>
    );

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Integrations are configured with environment variables in .env (see .env.example), then restart the panel.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <Radio className="size-4" /> Game log receiver
            </span>
            <State on={!!i?.logReceiver.udp} />
          </CardTitle>
          <CardDescription>Live chat, kill feed, scores and !ready. Turn it on per server with the “Live logs” switch.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <Row label="Listening on" value={i?.logReceiver.udp || "disabled (LOG_PORT=0)"} />
          <Row label="Game servers send to" value={i?.logReceiver.publicAddress || "—"} />
          <p className="text-xs text-muted-foreground">
            The default 127.0.0.1 only works for game servers on this machine. For servers on other LAN machines set LOG_HOST and LOG_PUBLIC_ADDRESS to this
            machine's LAN IP. Only log ingestion listens there; each server has its own secret.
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
          <CardDescription>Avatars, profile links and VAC / game ban flags in the players list. Set STEAM_API_KEY.</CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <Globe className="size-4" /> GeoIP country flags
            </span>
            <State on={!!i?.geoip} />
          </CardTitle>
          <CardDescription>
            Country flags from a local MaxMind GeoLite2-Country .mmdb file (free account at maxmind.com). Set GEOIP_DB. LAN addresses always show “LAN”.
          </CardDescription>
        </CardHeader>
      </Card>
      <WebhooksCard />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="size-4" /> Prometheus metrics
          </CardTitle>
          <CardDescription>
            Set METRICS_TOKEN and scrape <span className="font-mono">/metrics</span> with <span className="font-mono">Authorization: Bearer &lt;token&gt;</span>: server up, players, bots, ping,
            live matches, RCON commands and log lines.
          </CardDescription>
        </CardHeader>
      </Card>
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
