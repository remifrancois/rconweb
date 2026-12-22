import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/hooks";
import { STATIC_DEMO } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useLiveEvents } from "@/lib/live";
import { AppLayout } from "@/components/layout/app-layout";
import { LoginPage } from "@/features/auth/login-page";
import { DashboardPage } from "@/features/servers/dashboard-page";
const ServerPage = lazy(() => import("@/features/servers/server-page").then((m) => ({ default: m.ServerPage })));
const BroadcastPage = lazy(() => import("@/features/broadcast/broadcast-page").then((m) => ({ default: m.BroadcastPage })));
const AuditPage = lazy(() => import("@/features/audit/audit-page").then((m) => ({ default: m.AuditPage })));
const UsersPage = lazy(() => import("@/features/users/users-page").then((m) => ({ default: m.UsersPage })));
const RoadmapPage = lazy(() => import("@/features/roadmap/roadmap-page").then((m) => ({ default: m.RoadmapPage })));
const PresetsPage = lazy(() => import("@/features/presets/presets-page").then((m) => ({ default: m.PresetsPage })));
const MessagesPage = lazy(() => import("@/features/messages/messages-page").then((m) => ({ default: m.MessagesPage })));
const SchedulesPage = lazy(() => import("@/features/schedules/schedules-page").then((m) => ({ default: m.SchedulesPage })));
const ChatLogPage = lazy(() => import("@/features/chat/chat-log-page").then((m) => ({ default: m.ChatLogPage })));
const MatchesPage = lazy(() => import("@/features/matches/matches-page").then((m) => ({ default: m.MatchesPage })));
const SettingsPage = lazy(() => import("@/features/settings/settings-page").then((m) => ({ default: m.SettingsPage })));
const TournamentsPage = lazy(() => import("@/features/tournaments/tournaments-page").then((m) => ({ default: m.TournamentsPage })));
const TournamentPage = lazy(() => import("@/features/tournaments/tournament-page").then((m) => ({ default: m.TournamentPage })));
const LanEventPage = lazy(() => import("@/features/lan/lan-page").then((m) => ({ default: m.LanEventPage })));
const LanListPage = lazy(() => import("@/features/lan/lan-page").then((m) => ({ default: m.LanListPage })));
const WallPage = lazy(() => import("@/features/lan/wall-page").then((m) => ({ default: m.WallPage })));
const RankPage = lazy(() => import("@/features/rank/rank-page").then((m) => ({ default: m.RankPage })));
const AgentsPage = lazy(() => import("@/features/agents/agents-page").then((m) => ({ default: m.AgentsPage })));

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
    <Suspense
      fallback={
        <div className="flex h-svh items-center justify-center text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      }
    >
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
    </Suspense>
  );
}
