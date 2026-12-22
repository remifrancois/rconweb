import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useServers } from "@/lib/hooks";
import { LanEventHeader } from "@/features/lan/lan-event-header";
import { LanServersCard } from "@/features/lan/lan-servers-card";
import { LanBulkCard } from "@/features/lan/lan-bulk-card";
import { LanPlayersCard } from "@/features/lan/lan-players-card";
import { LanTournamentsCard } from "@/features/lan/lan-tournaments-card";

export function LanEventPage() {
  const id = Number(useParams().id);
  const ev = useQuery({ queryKey: ["lan", id], queryFn: () => api.lanEvent(id) });
  const players = useQuery({ queryKey: ["lan-players", id], queryFn: () => api.lanPlayers(id) });
  const tournaments = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });
  const { data: servers = [] } = useServers();

  const e = ev.data;
  if (!e) return null;
  const evServers = servers.filter((s) => e.serverIds.includes(s.id));

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <LanEventHeader e={e} />

      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <LanServersCard evServers={evServers} />
        <LanBulkCard eventId={id} />
      </div>

      <LanPlayersCard eventId={id} players={players.data} />

      <LanTournamentsCard eventId={id} tournaments={tournaments.data} />
    </div>
  );
}

