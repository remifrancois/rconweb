import { Radio } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useLive, useMatch } from "@/features/servers/hooks";
import { StartMatch } from "@/features/servers/tabs/match/start-match";
import { MatchBoard } from "@/features/servers/tabs/match/match-board";
import { LiveBoard } from "@/features/servers/tabs/match/live-board";

export function MatchPanel({ server }: { server: ServerView }) {
  const match = useMatch(server.id);
  const live = useLive(server.id);
  const m = match.data;
  const { t } = useT();

  return (
    <div className="grid gap-4">
      {live.data && !live.data.logsEnabled && (
        <Alert>
          <Radio />
          <AlertDescription>
            {t("match.logsOff")}
          </AlertDescription>
        </Alert>
      )}
      {m && m.phase !== "ended" ? <MatchBoard server={server} match={m} /> : <StartMatch server={server} last={m ?? null} />}
      {live.data && <LiveBoard live={live.data} />}
    </div>
  );
}
