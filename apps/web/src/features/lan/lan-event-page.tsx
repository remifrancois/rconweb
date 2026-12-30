import { useState } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { lanApi } from "@/lib/api-lan";
import { useServers } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { LanEventHeader } from "@/features/lan/lan-event-header";
import { LanServersCard } from "@/features/lan/lan-servers-card";
import { LanBulkCard } from "@/features/lan/lan-bulk-card";
import { LanPlayersCard } from "@/features/lan/lan-players-card";
import { LanTournamentsCard } from "@/features/lan/lan-tournaments-card";
import { ScheduleTab } from "./schedule-tab";
import { CallsTab } from "./calls-tab";
import { SeatingTab } from "./seating-tab";
import { RegistrationsTab } from "./registrations-tab";
import { SettingsCard } from "./settings-card";
import { AnnouncementsCard } from "./announcements-card";
import { ResultsCard } from "./results-card";
import { PublishCard } from "./publish-card";

export function LanEventPage() {
  const id = Number(useParams().id);
  const { t } = useT();
  const [tab, setTab] = useState("overview");
  const ev = useQuery({ queryKey: ["lan", id], queryFn: () => api.lanEvent(id) });
  const players = useQuery({ queryKey: ["lan-players", id], queryFn: () => api.lanPlayers(id) });
  const tournaments = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });
  const settings = useQuery({ queryKey: ["lan-settings", id], queryFn: () => lanApi.settings(id) });
  const { data: servers = [] } = useServers();

  const e = ev.data;
  if (!e) return null;
  const evServers = servers.filter((s) => e.serverIds.includes(s.id));
  const closed = !!settings.data?.closedAt;
  const evTournaments = (tournaments.data ?? []).filter((x) => x.lanEventId === id);

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <LanEventHeader e={e} closed={closed} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap group-data-horizontal/tabs:h-auto *:h-[26px]">
          <TabsTrigger value="overview">{t("lanx.tabs.overview")}</TabsTrigger>
          <TabsTrigger value="schedule">{t("lanx.tabs.schedule")}</TabsTrigger>
          <TabsTrigger value="calls">{t("lanx.tabs.calls")}</TabsTrigger>
          <TabsTrigger value="seating">{t("lanx.tabs.seating")}</TabsTrigger>
          <TabsTrigger value="registrations">{t("lanx.tabs.registrations")}</TabsTrigger>
          <TabsTrigger value="info">{t("lanx.tabs.info")}</TabsTrigger>
          <TabsTrigger value="results">{t("lanx.tabs.results")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="grid gap-5">
          <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
            <LanServersCard evServers={evServers} />
            <LanBulkCard eventId={id} />
          </div>
          <LanPlayersCard eventId={id} players={players.data} />
          <LanTournamentsCard eventId={id} tournaments={tournaments.data} />
        </TabsContent>
        <TabsContent value="schedule">
          <ScheduleTab eventId={id} tournaments={evTournaments} closed={closed} />
        </TabsContent>
        <TabsContent value="calls">
          <CallsTab eventId={id} tournaments={evTournaments} servers={evServers} closed={closed} />
        </TabsContent>
        <TabsContent value="seating">
          <SeatingTab eventId={id} closed={closed} />
        </TabsContent>
        <TabsContent value="registrations">
          <RegistrationsTab eventId={id} closed={closed} />
        </TabsContent>
        <TabsContent value="info" className="grid gap-5">
          <SettingsCard eventId={id} closed={closed} />
          <AnnouncementsCard eventId={id} closed={closed} />
        </TabsContent>
        <TabsContent value="results" className="grid gap-5">
          <ResultsCard eventId={id} closed={closed} />
          <PublishCard eventId={id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
