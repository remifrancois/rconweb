import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/hooks";
import { STATIC_DEMO } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useLiveEvents } from "@/lib/live";
import { AppLayout } from "@/components/app-layout";
import { LoginPage } from "@/pages/login";
import { DashboardPage } from "@/pages/dashboard";
const ServerPage = lazy(() => import("@/pages/server").then((m) => ({ default: m.ServerPage })));
const BroadcastPage = lazy(() => import("@/pages/broadcast").then((m) => ({ default: m.BroadcastPage })));
const AuditPage = lazy(() => import("@/pages/audit").then((m) => ({ default: m.AuditPage })));
const UsersPage = lazy(() => import("@/pages/users").then((m) => ({ default: m.UsersPage })));
const RoadmapPage = lazy(() => import("@/pages/roadmap").then((m) => ({ default: m.RoadmapPage })));
const PresetsPage = lazy(() => import("@/pages/presets").then((m) => ({ default: m.PresetsPage })));
const MessagesPage = lazy(() => import("@/pages/messages").then((m) => ({ default: m.MessagesPage })));
const SchedulesPage = lazy(() => import("@/pages/schedules").then((m) => ({ default: m.SchedulesPage })));
const ChatLogPage = lazy(() => import("@/pages/chat-log").then((m) => ({ default: m.ChatLogPage })));
const MatchesPage = lazy(() => import("@/pages/matches").then((m) => ({ default: m.MatchesPage })));
const SettingsPage = lazy(() => import("@/pages/settings").then((m) => ({ default: m.SettingsPage })));
const TournamentsPage = lazy(() => import("@/pages/tournaments").then((m) => ({ default: m.TournamentsPage })));
const TournamentPage = lazy(() => import("@/pages/tournament").then((m) => ({ default: m.TournamentPage })));
const LanEventPage = lazy(() => import("@/pages/lan").then((m) => ({ default: m.LanEventPage })));
const LanListPage = lazy(() => import("@/pages/lan").then((m) => ({ default: m.LanListPage })));
const WallPage = lazy(() => import("@/pages/wall").then((m) => ({ default: m.WallPage })));
const RankPage = lazy(() => import("@/pages/rank").then((m) => ({ default: m.RankPage })));
const AgentsPage = lazy(() => import("@/pages/agents").then((m) => ({ default: m.AgentsPage })));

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
