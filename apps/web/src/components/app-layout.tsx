import { Link, Outlet, useLocation, useMatch } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Crosshair,
  LayoutDashboard,
  LogOut,
  Megaphone,
  ScrollText,
  Users,
  Swords,
  Trophy,
  Network,

  Map as MapIcon,
  CircleDot,
  SlidersHorizontal,
  MessageSquareText,
  CalendarClock,
  MessagesSquare,
  Settings,
  Medal,
  HardDrive,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useAuth, useCan, useServers } from "@/lib/hooks";
import { useLiveConnected } from "@/lib/live";
import { cn } from "@/lib/utils";

const PLANNED: { label: string; icon: typeof Trophy; phase: number }[] = [];

export function AppLayout() {
  const { data: auth } = useAuth();
  const { data: servers } = useServers();
  const isAdmin = useCan("admin");
  const canOperate = useCan("operator");
  const live = useLiveConnected();
  const qc = useQueryClient();
  const location = useLocation();

  const logout = async () => {
    await api.logout().catch(() => undefined);
    qc.clear();
    await qc.invalidateQueries({ queryKey: ["auth"] });
  };

  const groups = new Map<string, typeof servers>();
  for (const s of servers ?? []) {
    const key = s.group || "Servers";
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <Link to="/" className="flex items-center gap-2 px-2 py-1.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Crosshair className="size-4" />
            </div>
            <div className="grid leading-tight group-data-[collapsible=icon]:hidden">
              <span className="font-semibold">RCON Admin</span>
              <span className="text-xs text-muted-foreground">CS 1.6 · CSS · CS2</span>
            </div>
          </Link>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <NavItem to="/" icon={LayoutDashboard} label="Dashboard" end />
                <NavItem to="/matches" icon={Swords} label="Matches" />
                <NavItem to="/tournaments" icon={Trophy} label="Tournaments" />
                <NavItem to="/lan" icon={Network} label="LAN events" />
                <NavItem to="/rank" icon={Medal} label="Rank" />
                {canOperate && <NavItem to="/broadcast" icon={Megaphone} label="Broadcast" />}
                <NavItem to="/messages" icon={MessageSquareText} label="Messages" />
                <NavItem to="/schedules" icon={CalendarClock} label="Schedules" />
                <NavItem to="/presets" icon={SlidersHorizontal} label="Presets" />
                <NavItem to="/chat" icon={MessagesSquare} label="Chat log" />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {isAdmin && (
            <SidebarGroup>
              <SidebarGroupLabel>Admin</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <NavItem to="/agents" icon={HardDrive} label="Server manager" />
                  <NavItem to="/audit" icon={ScrollText} label="Audit log" />
                  <NavItem to="/users" icon={Users} label="Users" />
                  <NavItem to="/settings" icon={Settings} label="Settings" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}

          {[...groups.entries()].map(([name, list]) => (
            <SidebarGroup key={name}>
              <SidebarGroupLabel>{name}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {list!.map((s) => (
                    <SidebarMenuItem key={s.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={location.pathname === `/servers/${s.id}`}
                        tooltip={s.name}
                      >
                        <Link to={`/servers/${s.id}`}>
                          <CircleDot
                            className={cn(
                              s.status?.online ? "text-emerald-500" : s.status ? "text-red-500" : "text-muted-foreground",
                            )}
                          />
                          <span className="truncate">{s.name}</span>
                        </Link>
                      </SidebarMenuButton>
                      {s.status?.info && (
                        <SidebarMenuBadge>
                          {s.status.info.players}/{s.status.info.maxPlayers}
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}

          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {PLANNED.map((p) => (
                  <SidebarMenuItem key={p.label}>
                    <SidebarMenuButton asChild tooltip={`${p.label} (phase ${p.phase})`} className="text-muted-foreground">
                      <Link to="/roadmap">
                        <p.icon />
                        <span>{p.label}</span>
                      </Link>
                    </SidebarMenuButton>
                    <SidebarMenuBadge>
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">P{p.phase}</span>
                    </SidebarMenuBadge>
                  </SidebarMenuItem>
                ))}
                <NavItem to="/roadmap" icon={MapIcon} label="Roadmap" />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="flex items-center gap-2 px-2 py-1 group-data-[collapsible=icon]:hidden">
            <div className="grid flex-1 leading-tight">
              <span className="truncate text-sm font-medium">{auth?.user?.username}</span>
              <span className="text-xs capitalize text-muted-foreground">{auth?.user?.role}</span>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" onClick={logout} aria-label="Sign out">
                  <LogOut />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Sign out</TooltipContent>
            </Tooltip>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <div className="flex-1" />
          <Badge variant="outline" className="gap-1.5">
            <span className={cn("size-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500 animate-pulse")} />
            {live ? "Live" : "Reconnecting"}
          </Badge>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

function NavItem({ to, icon: Icon, label, end }: { to: string; icon: typeof LayoutDashboard; label: string; end?: boolean }) {
  const match = useMatch({ path: to, end: end ?? false });
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={!!match} tooltip={label}>
        <Link to={to}>
          <Icon />
          <span>{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
