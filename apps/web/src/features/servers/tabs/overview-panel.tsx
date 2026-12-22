import { Activity, Map as MapIcon, Signal, Users } from "lucide-react";
import { PingText } from "@/components/shared/server-bits";
import { useLive, useMatch } from "@/features/servers/hooks";
import { type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Tile, ago } from "@/features/servers/tabs/overview/overview-bits";
import { DetailsCard } from "@/features/servers/tabs/overview/details-card";
import { NowPlayingCard } from "@/features/servers/tabs/overview/now-playing-card";
import { LiveDataCard } from "@/features/servers/tabs/overview/live-data-card";
import { TopPlayersCard } from "@/features/servers/tabs/overview/top-players-card";

/** One-screen answer to "is the server up, who's on it, what's playing". */
export function OverviewPanel({ server, onOpenTab }: { server: ServerView; onOpenTab: (tab: string) => void }) {
  const status = server.status;
  const info = status?.info;
  const live = useLive(server.id);
  const match = useMatch(server.id);
  const humans = info ? info.players - info.bots : 0;
  const m = match.data && match.data.phase !== "ended" ? match.data : null;
  const { t, tp, formatDateTime } = useT();

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          icon={Activity}
          label={t("overview.server")}
          value={status ? (status.online ? t("overview.running") : t("overview.down")) : t("overview.checking")}
          tone={status?.online ? "good" : status ? "bad" : undefined}
          sub={status?.online ? t("overview.checked", { ago: ago(t, formatDateTime, status.updatedAt) }) : (status?.error ?? "")}
        />
        <Tile icon={Users} label={t("dashboard.players")} value={info ? `${humans} / ${info.maxPlayers}` : "—"} sub={info ? tp("common.bots", info.bots) : ""} />
        <Tile icon={MapIcon} label={t("overview.currentMap")} value={info?.map ?? live.data?.map ?? "—"} sub={live.data?.round ? t("overview.round", { n: live.data.round }) : ""} />
        <Tile icon={Signal} label={t("overview.pingFromPanel")} value={<PingText ping={status?.ping} />} sub={info?.version ? `v${info.version}` : ""} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <DetailsCard server={server} />
        <NowPlayingCard live={live.data} m={m} onOpenTab={onOpenTab} />
        <LiveDataCard server={server} live={live.data} />
      </div>

      <TopPlayersCard serverId={server.id} onOpenTab={onOpenTab} />
    </div>
  );
}