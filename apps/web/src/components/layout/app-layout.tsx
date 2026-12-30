import { Outlet } from "react-router";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { STATIC_DEMO } from "@/lib/api";
import { DemoBanner } from "@/components/demo-banner";
import { StatusLights } from "@/components/status-lights";
import { useLiveConnected } from "@/lib/live";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { DisplayControls } from "@/components/layout/display-controls";
import { AppSidebar } from "@/components/layout/app-sidebar";

export function AppLayout() {
  const live = useLiveConnected() || STATIC_DEMO;
  const { t } = useT();

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        {STATIC_DEMO && <DemoBanner />}
        <header className={cn("sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur", STATIC_DEMO && "top-(--demo-banner-h)")}>
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <div className="flex-1" />
          <StatusLights />
          <DisplayControls className="hidden sm:flex" />
          <Badge variant="outline" className="gap-1.5">
            <span className={cn("size-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500 animate-pulse")} />
            {live ? t("nav.live") : t("nav.reconnecting")}
          </Badge>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

