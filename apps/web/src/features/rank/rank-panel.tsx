import { RankSummaryCards } from "@/features/rank/rank-summary-cards";
import { RankTable } from "@/features/rank/rank-table";
import { type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { RankChatToggle } from "@/features/rank/rank-chat-toggle";

export function RankPanel({ server }: { server: ServerView }) {
  const { t } = useT();
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("overview.rankIntro")} <span className="font-mono">!rank</span>, <span className="font-mono">/rank</span>, <span className="font-mono">!top</span> {t("common.or")}{" "}
          <span className="font-mono">!stats</span> {t("overview.rankIntroEnd")}
        </p>
        <div className="rounded-lg border px-3 py-1.5">
          <RankChatToggle serverId={server.id} />
        </div>
      </div>
      <RankSummaryCards serverId={server.id} />
      <RankTable serverId={server.id} />
    </div>
  );
}
