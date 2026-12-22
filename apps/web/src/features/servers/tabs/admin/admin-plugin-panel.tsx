import { useState } from "react";
import { Gavel, Megaphone, Terminal, Users, Vote } from "lucide-react";
import { ADMIN_PLUGIN_CATEGORIES, actionAvailable, type ActionCategory, type AdminPlugin, type CommandResult, type GameId } from "@rcon/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMeta } from "@/lib/hooks";
import { useT, type TKey } from "@/lib/i18n";
import { ActionCard } from "@/features/servers/tabs/actions-panel";
import { InGameReference } from "@/features/servers/tabs/admin/in-game-reference";

const ICONS: Record<string, typeof Gavel> = { admin: Gavel, targets: Users, chat: Megaphone, votes: Vote };

/** AMX Mod X (CS 1.6) or SourceMod (CS:S, CS2) admin commands, grouped, with the last command output. */
export function AdminPluginPanel({ serverId, game, plugin }: { serverId: number; game: GameId; plugin: AdminPlugin }) {
  const { t } = useT();
  const { data: meta } = useMeta();
  const [output, setOutput] = useState<{ label: string; results: CommandResult[] } | null>(null);
  const actions = (meta?.quickActions ?? []).filter((a) => ADMIN_PLUGIN_CATEGORIES.includes(a.category) && actionAvailable(a, game, plugin));

  return (
    <div className="grid gap-6">
      {output && (
        <Card className="gap-2 py-3">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Terminal className="size-4" /> {output.label}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4">
            <pre className="max-h-64 overflow-auto rounded-md bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">
              {output.results.map((r) => `> ${r.command}\n${r.ok ? r.output || t("admin.noOutput") : (r.error ?? "")}`).join("\n\n")}
            </pre>
          </CardContent>
        </Card>
      )}
      {ADMIN_PLUGIN_CATEGORIES.map((cat: ActionCategory) => {
        const list = actions.filter((a) => a.category === cat);
        if (!list.length) return null;
        const Icon = ICONS[cat] ?? Gavel;
        return (
          <section key={cat} className="grid gap-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Icon className="size-4" /> {t(`actions.cat.${cat}` as TKey)}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((a) => (
                <ActionCard key={a.id} action={a} serverId={serverId} game={game} onResult={(label, results) => setOutput({ label, results })} />
              ))}
            </div>
          </section>
        );
      })}
      <InGameReference plugin={plugin} />
    </div>
  );
}
