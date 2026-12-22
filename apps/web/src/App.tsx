import { Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/hooks";
import { STATIC_DEMO } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useLiveEvents } from "@/lib/live";
import { AppLayout } from "@/components/app-layout";
import { LoginPage } from "@/pages/login";
import { DashboardPage } from "@/pages/dashboard";
import { ServerPage } from "@/pages/server";
import { BroadcastPage } from "@/pages/broadcast";
import { AuditPage } from "@/pages/audit";
import { UsersPage } from "@/pages/users";
import { RoadmapPage } from "@/pages/roadmap";
import { PresetsPage } from "@/pages/presets";
import { MessagesPage } from "@/pages/messages";
import { SchedulesPage } from "@/pages/schedules";
import { ChatLogPage } from "@/pages/chat-log";
import { MatchesPage } from "@/pages/matches";
import { SettingsPage } from "@/pages/settings";
import { TournamentsPage } from "@/pages/tournaments";
import { TournamentPage } from "@/pages/tournament";
import { LanEventPage, LanListPage } from "@/pages/lan";
import { WallPage } from "@/pages/wall";
import { RankPage } from "@/pages/rank";
import { AgentsPage } from "@/pages/agents";

export function App() {
  const { data, isLoading, error } = useAuth();
  const { t } = useT();
  useLiveEvents(!!data?.user && !STATIC_DEMO);

  if (isLoading) {
    return (
      <div className="flex h-svh items-center justify-center text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex h-svh items-center justify-center text-sm text-destructive">
        {t("app.unreachable", { error: (error as Error).message })}
      </div>
    );
  }
  if (!data?.user) return <LoginPage setup={!!data?.setupRequired} demo={data?.demo} />;

  return (
    <Routes>
      <Route path="wall/:id" element={<WallPage />} />
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="servers/:id" element={<ServerPage />} />
        <Route path="broadcast" element={<BroadcastPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="roadmap" element={<RoadmapPage />} />
        <Route path="presets" element={<PresetsPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="schedules" element={<SchedulesPage />} />
        <Route path="chat" element={<ChatLogPage />} />
        <Route path="matches" element={<MatchesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="tournaments" element={<TournamentsPage />} />
        <Route path="tournaments/:id" element={<TournamentPage />} />
        <Route path="lan" element={<LanListPage />} />
        <Route path="lan/:id" element={<LanEventPage />} />
        <Route path="rank" element={<RankPage />} />
        <Route path="agents" element={<AgentsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
