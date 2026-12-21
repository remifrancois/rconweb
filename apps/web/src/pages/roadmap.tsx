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
    done: false,
    items: [
      "Match presets: 5v5 competitive (warmup, knife, LO3/MR12), 2v2 wingman, 1v1 aim/arena, practice, deathmatch, bot training",
      "Editable per-game config templates stored in the panel",
      "Log receiver (logaddress_add / logaddress_add_http): live chat, kills, round and score events",
      "!ready / !pause / !tech chat commands for vanilla servers",
      "Saved broadcast messages and auto messages every X minutes",
      "Scheduled commands (daily at a time or every X minutes)",
      "GeoIP country flags and Steam Web API (profiles, VAC bans)",
      "Ban list management (listid / listip, unban)",
      "Metamod, SourceMod, AMX Mod X and CounterStrikeSharp command sets",
    ],
  },
  {
    n: 3,
    title: "Tournaments, LAN and server manager",
    summary: "Run a full event from one screen.",
    done: false,
    items: [
      "Tournaments: teams and rosters, single elimination, double elimination, round robin groups, Swiss",
      "BO1/BO3/BO5 with map veto, seeding, automatic bracket progression",
      "Match orchestration: pick a free server, push config, team names, password and map; read scores from logs; GOTV demos",
      "LAN manager: events, server inventory per LAN, player check-in, big-screen wall view",
      "Server manager agent on game hosts: SteamCMD install/update, start/stop/restart, config editing, log tail",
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
