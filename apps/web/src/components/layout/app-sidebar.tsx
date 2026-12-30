import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarClock, Crosshair, HardDrive, LayoutDashboard, KeyRound, LogOut, Map as MapIcon, Medal, Megaphone, MessageSquareText, MessagesSquare, Network, Radar, ScrollText, Settings, SlidersHorizontal, Swords, Terminal, Trophy, Users } from "lucide-react";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, STATIC_DEMO } from "@/lib/api";
import { useAuth, useCan, useIsAdmin } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRoleText } from "@/lib/role-names";
import { PasswordButton } from "@/features/auth/password-button";
import { LangSwitcher } from "@/components/layout/lang-switcher";
import { NavItem } from "@/components/layout/nav-item";
import { ServerNavGroups } from "@/components/layout/server-nav-groups";

export function AppSidebar() {
  const { data: auth } = useAuth();
  const isAdmin = useIsAdmin();
  const canBroadcast = useCan("console.use");
  const canScan = useCan("servers.manage");
  const canAgents = useCan("agents.manage");
  const canAudit = useCan("audit.view");
  const hasAdminGroup = isAdmin || canScan || canAgents || canAudit;
  const roleText = useRoleText();
  const qc = useQueryClient();
  const { t } = useT();

  const logout = async () => {
    await api.logout().catch(() => undefined);
    qc.clear();
    await qc.invalidateQueries({ queryKey: ["auth"] });
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <Link to="/" className="flex items-center gap-2 px-2 py-1.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Crosshair className="size-4" />
          </div>
          <div className="grid leading-tight group-data-[collapsible=icon]:hidden">
            <span className="font-semibold">RCON Admin</span>
            <span className="text-xs text-muted-foreground">CS · TF2 · Q3 · Minecraft…</span>
          </div>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/" icon={LayoutDashboard} label={t("nav.dashboard")} end />
              <NavItem to="/matches" icon={Swords} label={t("nav.matches")} />
              <NavItem to="/tournaments" icon={Trophy} label={t("nav.tournaments")} />
              <NavItem to="/lan" icon={Network} label={t("nav.lan")} />
              <NavItem to="/rank" icon={Medal} label={t("nav.rank")} />
              {canBroadcast && <NavItem to="/broadcast" icon={Megaphone} label={t("nav.broadcast")} />}
              <NavItem to="/messages" icon={MessageSquareText} label={t("nav.messages")} />
              <NavItem to="/schedules" icon={CalendarClock} label={t("nav.schedules")} />
              <NavItem to="/presets" icon={SlidersHorizontal} label={t("nav.presets")} />
              <NavItem to="/chat" icon={MessagesSquare} label={t("nav.chat")} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {hasAdminGroup && (
          <SidebarGroup>
            <SidebarGroupLabel>{t("nav.admin")}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {canScan && <NavItem to="/scan" icon={Radar} label={t("nav.scan")} />}
                {canAgents && <NavItem to="/agents" icon={HardDrive} label={t("nav.agents")} />}
                {canAudit && <NavItem to="/audit" icon={ScrollText} label={t("nav.audit")} />}
                {isAdmin && <NavItem to="/users" icon={Users} label={t("nav.users")} />}
                {isAdmin && <NavItem to="/roles" icon={KeyRound} label={t("nav.roles")} />}
                <NavItem to="/settings" icon={Settings} label={t("nav.settings")} />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <ServerNavGroups />

        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.appendix")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/docs/server-setup" icon={BookOpen} label={t("nav.docsSetup")} />
              <NavItem to="/docs/commands/css" icon={Terminal} label={t("nav.docsCss")} />
              <NavItem to="/docs/commands/cs2" icon={Terminal} label={t("nav.docsCs2")} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {/* Everyone can pick a skin in Settings. */}
              {!hasAdminGroup && <NavItem to="/settings" icon={Settings} label={t("nav.settings")} />}
              <NavItem to="/roadmap" icon={MapIcon} label={t("nav.roadmap")} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-1 group-data-[collapsible=icon]:hidden">
          <div className="grid flex-1 leading-tight">
            <span className="truncate text-sm font-medium">{auth?.user?.username}</span>
            <span className="text-xs text-muted-foreground">{auth?.user && roleText.name(auth.user.role, auth.user.roleName)}</span>
          </div>
          <LangSwitcher />
          {!STATIC_DEMO && !auth?.demo && <PasswordButton />}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={logout} aria-label={t("nav.signOut")}>
                <LogOut />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("nav.signOut")}</TooltipContent>
          </Tooltip>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

