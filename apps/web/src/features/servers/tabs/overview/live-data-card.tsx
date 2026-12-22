import type { LiveState } from "@rcon/shared";
import { Bot, Clock, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Row, ago } from "@/features/servers/tabs/overview/overview-bits";
import { RankChatToggle } from "@/features/rank/rank-chat-toggle";

export function LiveDataCard({ server, live }: { server: ServerView; live: LiveState | undefined }) {
  const info = server.status?.info;
  const { t, formatDateTime } = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Radio className="size-4" /> {t("overview.liveData")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <Row k={t("overview.liveLogs")} v={live?.logsEnabled ? <Badge>{t("common.on")}</Badge> : <Badge variant="outline">{t("common.off")}</Badge>} />
        <Row
          k={t("overview.lastLogLine")}
          v={
            <span className="flex items-center gap-1">
              <Clock className="size-3" /> {ago(t, formatDateTime, live?.lastLogAt)}
            </span>
          }
        />
        <Row k={t("overview.playersSeen")} v={Object.keys(live?.players ?? {}).length} />
        <Row
          k={t("dashboard.bots")}
          v={
            <span className="flex items-center gap-1">
              <Bot className="size-3" /> {info?.bots ?? 0}
            </span>
          }
        />
        <RankChatToggle serverId={server.id} />
      </CardContent>
    </Card>
  );
}

