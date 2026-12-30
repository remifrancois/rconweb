import type { AdminPlugin, GameId, PlayerAction } from "../types.js";

/** Wire protocol used for remote administration. "none" = the game has no RCON the panel can speak. */
export type GameProtocol = "source-tcp" | "goldsrc-udp" | "q3-udp" | "minecraft-tcp" | "gamespy-query" | "none"
  | "quakeworld-udp" | "idtech4-udp" | "moh-udp" | "bf1942-tcp" | "bf2-tcp" | "frostbite-tcp" | "battleye-udp" | "hll-tcp" | "rust-ws" | "punkbuster-udp" | "gbx-tcp";

/** How the panel asks a server for its public status (no password involved). */
export type QueryKind = "a2s" | "a2s-goldsrc" | "q3-getstatus" | "minecraft-slp" | "gamespy1" | "none"
  /** The protocol driver answers (apps/server/src/protocols/engines). */
  | "quakeworld" | "idtech4" | "driver";

export type GameFamily = "goldsrc" | "source" | "source2" | "quake" | "minecraft" | "unreal" | "manual"
  | "idtech4" | "moh" | "refractor" | "frostbite" | "battleye" | "hll" | "rust" | "punkbuster" | "trackmania";

/** Kept for older code that spoke of "engines". */
export type Engine = GameFamily;

export const GAME_FAMILIES: Record<GameFamily, { label: string; order: number }> = {
  goldsrc: { label: "GoldSrc", order: 0 },
  source: { label: "Source", order: 1 },
  source2: { label: "Source 2", order: 2 },
  quake: { label: "Quake", order: 3 },
  minecraft: { label: "Minecraft", order: 4 },
  unreal: { label: "Unreal Engine", order: 5 },
  idtech4: { label: "id Tech 4", order: 6 },
  moh: { label: "Medal of Honor", order: 7 },
  refractor: { label: "Battlefield (Refractor)", order: 8 },
  frostbite: { label: "Battlefield (Frostbite)", order: 9 },
  battleye: { label: "BattlEye", order: 10 },
  hll: { label: "Hell Let Loose", order: 11 },
  rust: { label: "Rust", order: 12 },
  punkbuster: { label: "PunkBuster", order: 13 },
  trackmania: { label: "TrackMania", order: 14 },
  manual: { label: "Manual (tournaments only)", order: 15 },
};

/**
 * What a game can do. The UI and the API drive every feature from these flags:
 * a module without a capability simply hides (or rejects) that feature.
 */
export interface GameCapabilities {
  /** Can be added as a server the panel polls. False for manual-only games (tournaments with manual scores). */
  server: boolean;
  /** The panel can run commands through RCON. */
  rcon: boolean;
  /** The public status query works (status light, map, player count). */
  liveQuery: boolean;
  /** A player list is available (RCON status and/or query). */
  players: boolean;
  /** Player kick through RCON. */
  kick: boolean;
  /** Player ban through RCON (vanilla commands or admin plugin). */
  ban: boolean;
  /** The game has maps and the panel can change the current one. */
  changeMap: boolean;
  /** The game has a map concept (map pictures, map pool, veto). */
  maps: boolean;
  /** Console tab with command autocomplete. */
  console: boolean;
  /** Log receiver, live chat feed. */
  logs: boolean;
  /** Match manager (warmup, knife, LO3, pause, scores). */
  match: boolean;
  /** Player rank and stats from game logs. */
  rank: boolean;
  /** Bot controls. */
  bots: boolean;
  /** Quick actions tab. */
  quickActions: boolean;
  /** Config presets. */
  presets: boolean;
  /** Quick settings (cvar sliders). */
  quickSettings: boolean;
  /** SteamCMD install/start/stop through the panel's agent. */
  serverManager: boolean;
  /** Tournament games can be launched on a server through RCON (otherwise results are typed in by hand). */
  tournamentLaunch: boolean;
}

export type JoinScheme = "steam" | "none";

/** Protocol-specific help shown in the server form. The text lives in the i18n catalogue. */
export type GameHint = "ql-rcon" | "ut-query" | "ut-webadmin" | "minecraft-rcon" | "q3-rcon"
  | "quakeworld" | "idtech4" | "moh" | "bf1942" | "bf2" | "frostbite" | "battleye" | "hll" | "rust" | "punkbuster" | "gbx";

export type PlayerActionTemplates = Partial<Record<PlayerAction, string[]>>;

export interface GameModule {
  id: GameId;
  name: string;
  short: string;
  family: GameFamily;
  protocol: GameProtocol;
  query: QueryKind;
  /** Game port (what players connect to). */
  defaultPort: number;
  /** The status query port is the game port plus this (Unreal Tournament). */
  queryPortOffset: number;
  /** Default RCON port when it differs from the game port (Minecraft). */
  defaultRconPort: number | null;
  /** Steam app id (client), for Steam games. null for the others. */
  appId: number | null;
  /** Default user name of the remote administration login, or null when the protocol only has a password. */
  rconUser: string | null;
  /** Console command that sends a chat message. `{message}` is replaced by cleaned text. */
  say: string;
  /** Commands for the shared quick actions, by action id (see games.ts), e.g. { changelevel: ["map {map}"] }. */
  quick: Record<string, string[]>;
  /**
   * Console commands only admins may run, on top of the shared block list: stopping the server,
   * changing the admin password, loading code. Lower case; matches the first words of the line.
   */
  adminCommands: string[];
  /** "steam" builds a steam://connect link; other games have no join link. */
  join: JoinScheme;
  caps: GameCapabilities;
  plugins: AdminPlugin[];
  maps: string[];
  /** Console autocomplete. */
  commands: string[];
  /** Vanilla moderation commands (no admin plugin). */
  moderation: PlayerActionTemplates;
  /** The server cannot end a ban by itself: the panel doesn't offer a duration. */
  permanentBansOnly: boolean;
  /** Extra SourceMod group targets valid for this game (e.g. @ct/@t for CS, @red/@blue for TF2). */
  groupTargets: { value: string; label: string }[];
  hints: GameHint[];
  /** Name of the status query's gametype, for manual games the tournament can still use maps. */
  note?: string;
}

const NONE: GameCapabilities = {
  server: false, rcon: false, liveQuery: false, players: false, kick: false, ban: false, changeMap: false,
  maps: false, console: false, logs: false, match: false, rank: false, bots: false, quickActions: false,
  presets: false, quickSettings: false, serverManager: false, tournamentLaunch: false,
};

/** Builds a capability set from a base with overrides, so each module lists only what it can do. */
export const caps = (over: Partial<GameCapabilities>): GameCapabilities => ({ ...NONE, ...over });

/** Defaults every module shares; a module file passes only what differs. */
export function defineGame(m: Partial<GameModule> & Pick<GameModule, "id" | "name" | "short" | "family" | "caps">): GameModule {
  return {
    protocol: "none",
    query: "none",
    defaultPort: 0,
    queryPortOffset: 0,
    defaultRconPort: null,
    appId: null,
    rconUser: null,
    say: 'say "{message}"',
    quick: {},
    adminCommands: [],
    join: "none",
    plugins: ["none"],
    maps: [],
    commands: [],
    moderation: {},
    permanentBansOnly: false,
    groupTargets: [],
    hints: [],
    ...m,
  };
}
