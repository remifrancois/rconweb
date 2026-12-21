import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Phase {
  n: number;
  title: string;
  summary: string;
  done: boolean;
  items: string[];
}

// Keep in sync with docs/ROADMAP.md (the detailed version).
const PHASES: Phase[] = [
  {
    n: 1,
    title: "Core RCON",
    summary: "Control CS 1.6, CSS and CS2 servers from the browser.",
    done: true,
    items: [
      "Server list with live A2S status, map, players and ping",
      "Source RCON (TCP) for CSS/CS2 and GoldSrc RCON (UDP) for CS 1.6",
      "Console with command autocomplete and history",
      "Players via RCON status or A2S; kick, ban, IP ban, mute, gag per admin plugin",
      "Quick actions: bots, restart, warmup, pause, game mode, password, exec, shutdown",
      "Maps: stock list, server list (maps *), Workshop maps and collections",
      "Broadcast one command to many servers",
      "Users with admin/operator/viewer roles and an audit log",
    ],
  },
  {
    n: 2,
    title: "Match operations",
    summary: "One-click match setups, chat and automation.",
    done: true,
    items: [
      "Match presets: 5v5 competitive (MR12 on CS2, MR15 + LO3 on CSS/1.6), 2v2 wingman, 1v1 aim duel, practice, deathmatch, bot training",
      "Match manager: !ready, CS2 knife round with !stay / !switch, !pause / !tech / !unpause, halftime on CSS/1.6, live score and winner",
      "Editable per-game config presets stored in the panel",
      "Log receiver (logaddress_add / logaddress_add_http): live chat, kill feed, scoreboard, raw log",
      "Chat log with search by text, name or SteamID",
      "Saved broadcast messages and auto messages every X minutes",
      "Scheduled commands (daily at a time or every X minutes)",
      "GeoIP country flags (local MaxMind file) and Steam Web API (avatars, VAC / game bans)",
      "Ban list (listid / listip) and unban through the server's admin plugin",
    ],
  },
  {
    n: 3,
    title: "Tournaments, LAN and server manager",
    summary: "Run a full event from one screen.",
    done: true,
    items: [
      "Tournaments: single elimination (byes, third place), double elimination (grand final reset), round robin groups, Swiss (Buchholz)",
      "BO1/BO3/BO5 with map veto, seeding, automatic bracket progression and result corrections",
      "“Start this game”: preview and run the whole RCON workflow (logs, GOTV, map, config, team names, password, warmup, !ready, knife/LO3) on a free server",
      "Scores read from the logs, next map of a series launched automatically, demos recorded and stopped",
      "LAN events: server inventory, player check-in with CSV import, bulk actions, big-screen wall view",
      "Server manager agent: SteamCMD install/update/validate, start/stop/restart with crash restart, console, cfg editing, one-click “add to panel”, mutual TLS",
      "Server overview tab and Rank: kills, deaths, HS, assists, bomb plays, weapons, ELO-style skill, !rank / /rank / !top / !stats in chat",
      "Plugin command sets for Metamod, SourceMod, AMX Mod X and CounterStrikeSharp",
    ],
  },
  {
    n: 4,
    title: "Integrations and packaging",
    summary: "Notifications, monitoring, languages, containers.",
    done: true,
    items: [
      "Discord and JSON webhooks: match live/end, series and tournament results, bans, server down/up",
      "Prometheus /metrics with a bearer token",
      "French / English interface",
      "Docker image and compose file (ports published on 127.0.0.1 only)",
    ],
  },
];

export function RoadmapPage() {
  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Roadmap</h1>
        <p className="text-sm text-muted-foreground">What ships now and what comes next.</p>
      </div>
      {PHASES.map((p) => (
        <Card key={p.n} className={cn(!p.done && "border-dashed")}>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Badge variant={p.done ? "default" : "outline"}>Phase {p.n}</Badge>
              <CardTitle>{p.title}</CardTitle>
              {p.done && <span className="text-xs text-emerald-500">Available</span>}
            </div>
            <CardDescription>{p.summary}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {p.items.map((i) => (
                <li key={i} className="flex gap-2 text-sm">
                  {p.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span className={cn(!p.done && "text-muted-foreground")}>{i}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
