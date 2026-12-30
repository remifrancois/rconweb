import { lazy, Suspense, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/hooks";
import { api, STATIC_DEMO } from "@/lib/api";
import { setPanelAppearance } from "@/lib/skin";
import { useT } from "@/lib/i18n";
import { useLiveEvents } from "@/lib/live";
import { DemoFrame } from "@/components/demo-banner";
import { AppLayout } from "@/components/layout/app-layout";
import { LoginPage } from "@/features/auth";
// Dashboard stays eager (landing route); the servers feature has no index so the server page chunk is not pulled into the entry chunk.
import { DashboardPage } from "@/features/servers/dashboard-page";
const ServerPage = lazy(() => import("@/features/servers/server-page").then((m) => ({ default: m.ServerPage })));
const BroadcastPage = lazy(() => import("@/features/broadcast").then((m) => ({ default: m.BroadcastPage })));
const AuditPage = lazy(() => import("@/features/audit").then((m) => ({ default: m.AuditPage })));
const UsersPage = lazy(() => import("@/features/users").then((m) => ({ default: m.UsersPage })));
const RolesPage = lazy(() => import("@/features/roles").then((m) => ({ default: m.RolesPage })));
const RoadmapPage = lazy(() => import("@/features/roadmap").then((m) => ({ default: m.RoadmapPage })));
const PresetsPage = lazy(() => import("@/features/presets").then((m) => ({ default: m.PresetsPage })));
const MessagesPage = lazy(() => import("@/features/messages").then((m) => ({ default: m.MessagesPage })));
const SchedulesPage = lazy(() => import("@/features/schedules").then((m) => ({ default: m.SchedulesPage })));
const ChatLogPage = lazy(() => import("@/features/chat").then((m) => ({ default: m.ChatLogPage })));
const MatchesPage = lazy(() => import("@/features/matches").then((m) => ({ default: m.MatchesPage })));
const SettingsPage = lazy(() => import("@/features/settings").then((m) => ({ default: m.SettingsPage })));
const TournamentsPage = lazy(() => import("@/features/tournaments").then((m) => ({ default: m.TournamentsPage })));
const TournamentPage = lazy(() => import("@/features/tournaments").then((m) => ({ default: m.TournamentPage })));
const LanEventPage = lazy(() => import("@/features/lan").then((m) => ({ default: m.LanEventPage })));
const LanListPage = lazy(() => import("@/features/lan").then((m) => ({ default: m.LanListPage })));
const NowPlayingPage = lazy(() => import("@/features/lan").then((m) => ({ default: m.NowPlayingPage })));
const WallPage = lazy(() => import("@/features/lan").then((m) => ({ default: m.WallPage })));
const RankPage = lazy(() => import("@/features/rank").then((m) => ({ default: m.RankPage })));
const ScanPage = lazy(() => import("@/features/scan").then((m) => ({ default: m.ScanPage })));
const CommandsPage = lazy(() => import("@/features/docs").then((m) => ({ default: m.CommandsPage })));
const ServerSetupPage = lazy(() => import("@/features/docs").then((m) => ({ default: m.ServerSetupPage })));
const AgentsPage = lazy(() => import("@/features/agents").then((m) => ({ default: m.AgentsPage })));

export function App() {
  const { data, isLoading, error } = useAuth();
  const { t } = useT();
  useLiveEvents(!!data?.user && !STATIC_DEMO);
  // The sign-in page only gets the panel's theme; the shared ones come once signed in.
  const appearance = useQuery({ queryKey: ["appearance", !!data?.user], queryFn: api.appearance, enabled: !isLoading, staleTime: Infinity });
  useEffect(() => {
    if (appearance.data) setPanelAppearance(appearance.data);
  }, [appearance.data]);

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
  if (!data?.user) {
    return (
      <DemoFrame>
        <LoginPage setup={!!data?.setupRequired} codeRequired={data?.setupCodeRequired} demo={data?.demo} />
      </DemoFrame>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="flex h-svh items-center justify-center text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      }
    >
    <Routes>
      <Route path="wall/:id" element={<DemoFrame><WallPage /></DemoFrame>} />
      <Route path="live/:id" element={<DemoFrame><NowPlayingPage /></DemoFrame>} />
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="servers/:id" element={<ServerPage />} />
        <Route path="broadcast" element={<BroadcastPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="roles" element={<RolesPage />} />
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
        <Route path="scan" element={<ScanPage />} />
        <Route path="agents" element={<AgentsPage />} />
        <Route path="docs/server-setup" element={<ServerSetupPage />} />
        <Route path="docs/commands/:game" element={<CommandsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
