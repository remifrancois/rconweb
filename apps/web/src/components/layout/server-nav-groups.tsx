import { Link, useLocation } from "react-router";
import { CircleDot } from "lucide-react";
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useServers } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function ServerNavGroups() {
  const { data: servers } = useServers();
  const location = useLocation();
  const { t } = useT();

  const groups = new Map<string, typeof servers>();
  for (const s of servers ?? []) {
    const key = s.group || t("common.servers");
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }

  return (
    <>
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
                  className={cn(s.status?.info && "pr-14")}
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
    </>
  );
}

