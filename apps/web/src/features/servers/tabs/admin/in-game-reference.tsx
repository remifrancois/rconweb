import { Gamepad2 } from "lucide-react";
import type { AdminPlugin } from "@rcon/shared";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n";

/** Commands that only work from inside the game (menus open on a player's screen, chat triggers). */
const REFERENCE: Partial<Record<AdminPlugin, { menus: string[]; chat: string[] }>> = {
  amxmodx: {
    menus: ["amxmodmenu", "amx_mapmenu", "amx_kickmenu", "amx_banmenu", "amx_slapmenu", "amx_teammenu", "amx_votemapmenu", "amx_restmenu"],
    chat: ["/hp", "/statsme", "/stats", "/top15", "/rank", "nextmap", "timeleft", "thetime"],
  },
  sourcemod: {
    menus: ["sm_admin", "!admin", "sm_revote"],
    chat: ["!command (public)", "/command (silent)", "!rtv", "!nominate", "!votemap"],
  },
};

export function InGameReference({ plugin }: { plugin: AdminPlugin }) {
  const { t } = useT();
  const ref = REFERENCE[plugin];
  if (!ref) return null;
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Gamepad2 className="size-4" /> {t("admin.inGameTitle")}
        </CardTitle>
        <CardDescription className="text-xs">{t("admin.inGameDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4 text-xs sm:grid-cols-2">
        <div className="grid gap-1.5">
          <div className="font-medium text-muted-foreground">{t("admin.menus")}</div>
          <div className="flex flex-wrap gap-1.5">
            {ref.menus.map((m) => (
              <code key={m} className="rounded bg-muted px-1.5 py-0.5">
                {m}
              </code>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <div className="font-medium text-muted-foreground">{t("admin.chat")}</div>
          <div className="flex flex-wrap gap-1.5">
            {ref.chat.map((m) => (
              <code key={m} className="rounded bg-muted px-1.5 py-0.5">
                {m}
              </code>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
