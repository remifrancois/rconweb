import { Navigate, Route, Routes } from "react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/hooks";
import { useLiveEvents } from "@/lib/live";
import { AppLayout } from "@/components/app-layout";
import { LoginPage } from "@/pages/login";
import { DashboardPage } from "@/pages/dashboard";
import { ServerPage } from "@/pages/server";
import { BroadcastPage } from "@/pages/broadcast";
import { AuditPage } from "@/pages/audit";
import { UsersPage } from "@/pages/users";
import { RoadmapPage } from "@/pages/roadmap";

export function App() {
  const { data, isLoading, error } = useAuth();
  useLiveEvents(!!data?.user);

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
        Cannot reach the RCON Admin server: {(error as Error).message}
      </div>
    );
  }
  if (!data?.user) return <LoginPage setup={!!data?.setupRequired} />;

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="servers/:id" element={<ServerPage />} />
        <Route path="broadcast" element={<BroadcastPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="roadmap" element={<RoadmapPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
