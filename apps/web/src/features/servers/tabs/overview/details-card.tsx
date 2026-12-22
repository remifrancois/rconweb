import { Gamepad2, Shield } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PlayerBar } from "@/components/shared/server-bits";
import { type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Row } from "@/features/servers/tabs/overview/overview-bits";

export function DetailsCard({ server }: { server: ServerView }) {
  const info = server.status?.info;
  const { t } = useT();
  const module = GAMES[server.game];
  const steam = module.join === "steam";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Gamepad2 className="size-4" /> {t("overview.details")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <Row k={t("overview.nameA2s")} v={info?.name ?? "—"} />
        <Row k={t("servers.game")} v={GAMES[server.game].name} />
        <Row k={t("overview.address")} v={<span className="font-mono">{`${server.host}:${server.port}`}</span>} />
        <Row k={t("overview.slots")} v={info ? <PlayerBar players={info.players} max={info.maxPlayers} bots={info.bots} /> : "—"} />
        {info && !module.caps.maps && info.version && <Row k={t("overview.version")} v={<span className="font-mono text-xs">{info.version}</span>} />}
        <Row
          k={t("overview.security")}
          v={
            info ? (
              <span className="flex gap-1">
                {steam && (
                  <Badge variant={info.vac ? "default" : "outline"}>
                    <Shield /> {info.vac ? "VAC" : t("overview.noVac")}
                  </Badge>
                )}
                <Badge variant="outline">{info.visibility === "private" ? t("overview.passwordProtected") : t("overview.public")}</Badge>
              </span>
            ) : (
              "—"
            )
          }
        />
        {steam && <Row k={t("overview.type")} v={info ? `${info.serverType === "d" ? t("overview.dedicated") : info.serverType === "l" ? t("overview.listen") : info.serverType} · ${info.environment === "l" ? "Linux" : info.environment === "w" ? "Windows" : info.environment}` : "—"} />}
        {info?.keywords && <Row k={t("overview.tags")} v={<span className="font-mono text-xs">{info.keywords}</span>} />}
      </CardContent>
    </Card>
  );
}

