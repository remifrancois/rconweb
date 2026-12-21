import type { AdminPlugin, GameId, PlayerAction } from "./types.js";

export type Engine = "goldsrc" | "source" | "source2";

export interface GameProfile {
  id: GameId;
  name: string;
  short: string;
  engine: Engine;
  /** How the RCON link works: GoldSrc uses UDP challenge RCON, Source/Source 2 use TCP Source RCON. */
  rconProtocol: "goldsrc-udp" | "source-tcp";
  defaultPort: number;
  /** Steam app id, used to build steam:// join links. */
  appId: number;
  plugins: AdminPlugin[];
  maps: string[];
  commands: string[];
}

export const GAMES: Record<GameId, GameProfile> = {
  cs16: {
    id: "cs16",
    name: "Counter-Strike 1.6",
    short: "CS 1.6",
    engine: "goldsrc",
    rconProtocol: "goldsrc-udp",
    defaultPort: 27015,
    appId: 10,
    plugins: ["none", "amxmodx"],
    maps: [
      "de_dust2", "de_inferno", "de_nuke", "de_train", "de_aztec", "de_cbble", "de_prodigy",
      "de_dust", "de_cpl_mill", "de_tuscan", "de_season", "cs_office",
      "cs_italy", "cs_assault", "cs_militia", "cs_estate", "cs_siege", "aim_map", "fy_iceworld",
    ],
    commands: [
      "status", "users", "maps *", "changelevel", "restart", "sv_restart", "sv_restartround",
      "mp_timelimit", "mp_maxrounds", "mp_winlimit", "mp_roundtime", "mp_freezetime", "mp_buytime",
      "mp_c4timer", "mp_startmoney", "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams",
      "mp_footsteps", "mp_flashlight", "mp_forcecamera", "mp_forcechasecam", "mp_tkpunish",
      "mp_autokick", "sv_gravity", "sv_cheats", "sv_password", "sv_alltalk", "sv_maxspeed",
      "hostname", "say", "kick", "banid", "removeid", "listid", "writeid", "addip", "removeip",
      "listip", "writeip", "exec", "log", "pausable", "pause", "sv_contact",
      "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_quota", "bot_difficulty",
      "bot_join_after_player", "bot_knives_only", "bot_pistols_only", "bot_all_weapons",
      "amx_kick", "amx_ban", "amx_banip", "amx_unban", "amx_map", "amx_slay", "amx_slap",
      "amx_who", "amx_cvar", "amx_say", "amx_psay", "amx_gag", "amx_ungag", "amx_plugins",
      "meta list", "meta version", "quit",
    ],
  },
  css: {
    id: "css",
    name: "Counter-Strike: Source",
    short: "CSS",
    engine: "source",
    rconProtocol: "source-tcp",
    defaultPort: 27015,
    appId: 240,
    plugins: ["none", "sourcemod"],
    maps: [
      "de_dust2", "de_inferno", "de_nuke", "de_train", "de_aztec", "de_cbble", "de_piranesi",
      "de_prodigy", "de_chateau", "de_port", "de_tides", "de_dust", "cs_office", "cs_italy",
      "cs_assault", "cs_compound", "cs_havana", "cs_militia",
    ],
    commands: [
      "status", "users", "maps *", "changelevel", "mp_restartgame", "mp_timelimit", "mp_maxrounds",
      "mp_winlimit", "mp_roundtime", "mp_freezetime", "mp_buytime", "mp_c4timer", "mp_startmoney",
      "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams", "mp_forcecamera", "mp_allowspectators",
      "sv_gravity", "sv_cheats", "sv_password", "sv_alltalk", "sv_pausable", "sv_lan", "hostname",
      "say", "kick", "kickid", "banid", "removeid", "listid", "writeid", "addip", "removeip",
      "listip", "writeip", "exec", "log", "pause", "unpause",
      "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_kill", "bot_quota", "bot_quota_mode",
      "bot_difficulty", "bot_join_after_player", "bot_knives_only", "bot_pistols_only", "bot_stop",
      "sm_kick", "sm_ban", "sm_unban", "sm_banip", "sm_addban", "sm_map", "sm_slay", "sm_slap",
      "sm_who", "sm_cvar", "sm_say", "sm_csay", "sm_psay", "sm_mute", "sm_unmute", "sm_gag",
      "sm_ungag", "sm_silence", "sm_unsilence", "sm plugins list", "meta list", "meta version",
      "quit",
    ],
  },
  cs2: {
    id: "cs2",
    name: "Counter-Strike 2",
    short: "CS2",
    engine: "source2",
    rconProtocol: "source-tcp",
    defaultPort: 27015,
    appId: 730,
    plugins: ["none", "cssharp", "sourcemod"],
    maps: [
      "de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_vertigo",
      "de_overpass", "de_train", "de_italy", "cs_office", "cs_italy", "ar_baggage", "ar_shoots",
    ],
    commands: [
      "status", "status_json", "users", "maps *", "changelevel", "map", "ds_workshop_changelevel",
      "host_workshop_map", "host_workshop_collection", "host_workshop_map_count", "mapgroup",
      "mp_restartgame", "mp_warmup_start", "mp_warmup_end", "mp_warmuptime", "mp_warmup_pausetimer",
      "mp_pause_match", "mp_unpause_match", "mp_timeout_ct", "mp_timeout_t", "mp_maxrounds",
      "mp_overtime_enable", "mp_overtime_maxrounds", "mp_roundtime", "mp_roundtime_defuse",
      "mp_freezetime", "mp_buytime", "mp_buy_anywhere", "mp_c4timer", "mp_startmoney", "mp_maxmoney",
      "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams", "mp_halftime", "mp_match_can_clinch",
      "mp_teamname_1", "mp_teamname_2", "mp_swapteams", "mp_scrambleteams", "mp_backup_restore_load_file",
      "mp_backup_round_file", "mp_respawn_on_death_ct", "mp_respawn_on_death_t", "game_type",
      "game_mode", "game_alias", "sv_cheats", "sv_password", "sv_alltalk", "sv_infinite_ammo",
      "sv_grenade_trajectory_prac_pipreview", "sv_showimpacts", "sv_hibernate_when_empty", "hostname",
      "say", "kickid", "kick", "banid", "listid", "writeid", "exec", "tv_enable", "tv_record",
      "tv_stoprecord", "tv_delay", "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_kill",
      "bot_quota", "bot_quota_mode", "bot_difficulty", "bot_stop", "bot_freeze", "bot_place",
      "bot_dont_shoot", "css_plugins list", "css_kick", "css_ban", "css_unban", "css_mute",
      "css_unmute", "css_gag", "css_ungag", "css_silence", "css_map", "css_wsmap", "css_slay",
      "css_say", "css_who", "meta list", "meta version", "quit",
    ],
  },
};

export const GAME_IDS = Object.keys(GAMES) as GameId[];

export const PLUGIN_LABELS: Record<AdminPlugin, string> = {
  none: "Vanilla (no admin plugin)",
  amxmodx: "AMX Mod X",
  sourcemod: "SourceMod",
  cssharp: "CounterStrikeSharp + CS2-SimpleAdmin",
};

// ---------------------------------------------------------------------------
// Quick actions: parameterised command bundles rendered as buttons in the UI.
// Templates use {param} placeholders. The server validates every parameter
// against its declared type before substitution, so a value can never smuggle
// a second command (";" and quotes are rejected or stripped).
// ---------------------------------------------------------------------------

export type ParamType = "map" | "int" | "text" | "select" | "workshop" | "token";

export interface ActionParam {
  name: string;
  label: string;
  type: ParamType;
  min?: number;
  max?: number;
  default?: string | number;
  options?: { value: string; label: string }[];
  placeholder?: string;
}

export type ActionCategory = "map" | "match" | "bots" | "mode" | "server" | "plugins";

export interface QuickAction {
  id: string;
  label: string;
  description: string;
  category: ActionCategory;
  params?: ActionParam[];
  /** Commands per game. A game without an entry does not offer the action. */
  commands: Partial<Record<GameId, string[]>>;
  /** Name of an int param: the command list is sent that many times. */
  repeat?: string;
  /** Only offered when the server runs one of these admin plugins. */
  plugins?: AdminPlugin[];
  danger?: boolean;
}

const ALL = (cmds: string[]): Record<GameId, string[]> => ({ cs16: cmds, css: cmds, cs2: cmds });

const TEAM_OPTIONS = [
  { value: "", label: "Auto" },
  { value: "_ct", label: "CT" },
  { value: "_t", label: "T" },
];

export const QUICK_ACTIONS: QuickAction[] = [
  {
    id: "changelevel",
    label: "Change map",
    description: "Load another map now.",
    category: "map",
    params: [{ name: "map", label: "Map", type: "map" }],
    commands: ALL(["changelevel {map}"]),
  },
  {
    id: "workshop-map",
    label: "Workshop map",
    description: "Download and host a Steam Workshop map by its file id.",
    category: "map",
    params: [{ name: "id", label: "Workshop id", type: "workshop", placeholder: "3070284539" }],
    commands: { cs2: ["host_workshop_map {id}"] },
  },
  {
    id: "workshop-collection",
    label: "Workshop collection",
    description: "Host a Steam Workshop collection as the map group.",
    category: "map",
    params: [{ name: "id", label: "Collection id", type: "workshop" }],
    commands: { cs2: ["host_workshop_collection {id}"] },
  },
  {
    id: "restart",
    label: "Restart game",
    description: "Restart the round/match after N seconds (scores reset).",
    category: "match",
    params: [{ name: "seconds", label: "Delay (s)", type: "int", min: 1, max: 15, default: 1 }],
    commands: {
      cs16: ["sv_restart {seconds}"],
      css: ["mp_restartgame {seconds}"],
      cs2: ["mp_restartgame {seconds}"],
    },
  },
  {
    id: "warmup-start",
    label: "Start warmup",
    description: "Enter an endless warmup until you end it.",
    category: "match",
    commands: { cs2: ["mp_warmup_pausetimer 1", "mp_warmup_start"] },
  },
  {
    id: "warmup-end",
    label: "End warmup",
    description: "Leave warmup and go live.",
    category: "match",
    commands: { cs2: ["mp_warmup_pausetimer 0", "mp_warmup_end"] },
  },
  {
    id: "pause",
    label: "Pause match",
    description: "Freeze the match at the next freeze time.",
    category: "match",
    commands: { cs2: ["mp_pause_match"], css: ["sv_pausable 1", "pause"], cs16: ["pausable 1", "pause"] },
  },
  {
    id: "unpause",
    label: "Unpause match",
    description: "Resume a paused match.",
    category: "match",
    commands: { cs2: ["mp_unpause_match"], css: ["unpause", "sv_pausable 0"], cs16: ["pause", "pausable 0"] },
  },
  {
    id: "swap-teams",
    label: "Swap teams",
    description: "Swap CT and T sides.",
    category: "match",
    commands: { cs2: ["mp_swapteams"] },
  },
  {
    id: "say",
    label: "Say",
    description: "Send a chat message from the console.",
    category: "server",
    params: [{ name: "message", label: "Message", type: "text" }],
    commands: ALL(['say "{message}"']),
  },
  {
    id: "bot-add",
    label: "Add bots",
    description: "Add N bots (CS 1.6 needs ZBot or POD-Bot installed).",
    category: "bots",
    params: [
      { name: "count", label: "Count", type: "int", min: 1, max: 20, default: 1 },
      { name: "team", label: "Team", type: "select", options: TEAM_OPTIONS, default: "" },
    ],
    repeat: "count",
    commands: ALL(["bot_add{team}"]),
  },
  {
    id: "bot-quota",
    label: "Bot quota",
    description: "Keep the server filled to N bots.",
    category: "bots",
    params: [
      { name: "count", label: "Quota", type: "int", min: 0, max: 32, default: 10 },
      {
        name: "mode",
        label: "Mode",
        type: "select",
        default: "fill",
        options: [
          { value: "normal", label: "Normal" },
          { value: "fill", label: "Fill" },
          { value: "match", label: "Match" },
        ],
      },
    ],
    commands: { cs16: ["bot_quota {count}"], css: ["bot_quota_mode {mode}", "bot_quota {count}"], cs2: ["bot_quota_mode {mode}", "bot_quota {count}"] },
  },
  {
    id: "bot-difficulty",
    label: "Bot difficulty",
    description: "0 easy, 1 normal, 2 hard, 3 expert.",
    category: "bots",
    params: [
      {
        name: "level",
        label: "Difficulty",
        type: "select",
        default: "2",
        options: [
          { value: "0", label: "Easy" },
          { value: "1", label: "Normal" },
          { value: "2", label: "Hard" },
          { value: "3", label: "Expert" },
        ],
      },
    ],
    commands: ALL(["bot_difficulty {level}"]),
  },
  {
    id: "bot-kick",
    label: "Kick all bots",
    description: "Remove every bot and set the quota to 0.",
    category: "bots",
    commands: ALL(["bot_quota 0", "bot_kick"]),
  },
  {
    id: "game-mode",
    label: "Game mode",
    description: "Switch CS2 game mode. Applies on the next map load.",
    category: "mode",
    params: [
      {
        name: "mode",
        label: "Mode",
        type: "select",
        default: "competitive",
        options: [
          { value: "casual", label: "Casual" },
          { value: "competitive", label: "Competitive (5v5)" },
          { value: "wingman", label: "Wingman (2v2)" },
          { value: "deathmatch", label: "Deathmatch" },
          { value: "armsrace", label: "Arms Race" },
        ],
      },
    ],
    commands: { cs2: ["game_alias {mode}"] },
  },
  {
    id: "password",
    label: "Server password",
    description: "Set the join password. Leave empty to remove it.",
    category: "server",
    params: [{ name: "password", label: "Password", type: "text" }],
    commands: ALL(['sv_password "{password}"']),
  },
  {
    id: "exec",
    label: "Exec config",
    description: "Run a .cfg file from the server cfg folder.",
    category: "server",
    params: [{ name: "file", label: "File", type: "map", placeholder: "server.cfg" }],
    commands: ALL(["exec {file}"]),
  },
  // ------------------------------------------------------------------ plugin command sets
  {
    id: "meta-list",
    label: "Metamod plugins",
    description: "List Metamod plugins and their status.",
    category: "plugins",
    plugins: ["amxmodx", "sourcemod", "cssharp"],
    commands: ALL(["meta list"]),
  },
  {
    id: "meta-version",
    label: "Metamod version",
    description: "Show the Metamod build.",
    category: "plugins",
    plugins: ["amxmodx", "sourcemod", "cssharp"],
    commands: ALL(["meta version"]),
  },
  {
    id: "amxx-plugins",
    label: "AMXX plugins",
    description: "List AMX Mod X plugins.",
    category: "plugins",
    plugins: ["amxmodx"],
    commands: { cs16: ["amxx plugins"] },
  },
  {
    id: "amxx-modules",
    label: "AMXX modules",
    description: "List AMX Mod X modules.",
    category: "plugins",
    plugins: ["amxmodx"],
    commands: { cs16: ["amxx modules"] },
  },
  {
    id: "amxx-reload-admins",
    label: "Reload admins",
    description: "Reload users.ini / the admin database.",
    category: "plugins",
    plugins: ["amxmodx"],
    commands: { cs16: ["amx_reloadadmins"] },
  },
  {
    id: "sm-plugins",
    label: "SourceMod plugins",
    description: "List SourceMod plugins.",
    category: "plugins",
    plugins: ["sourcemod"],
    commands: { css: ["sm plugins list"], cs2: ["sm plugins list"] },
  },
  {
    id: "sm-reload",
    label: "Reload SM plugin",
    description: "Reload one SourceMod plugin by file name.",
    category: "plugins",
    plugins: ["sourcemod"],
    params: [{ name: "plugin", label: "Plugin", type: "token", placeholder: "basecommands" }],
    commands: { css: ["sm plugins reload {plugin}"], cs2: ["sm plugins reload {plugin}"] },
  },
  {
    id: "sm-refresh",
    label: "Refresh SM plugins",
    description: "Load new plugins and unload removed ones.",
    category: "plugins",
    plugins: ["sourcemod"],
    commands: { css: ["sm plugins refresh"], cs2: ["sm plugins refresh"] },
  },
  {
    id: "sm-reload-admins",
    label: "Reload admins",
    description: "Reload SourceMod admins and overrides.",
    category: "plugins",
    plugins: ["sourcemod"],
    commands: { css: ["sm_reloadadmins"], cs2: ["sm_reloadadmins"] },
  },
  {
    id: "css-plugins",
    label: "CS# plugins",
    description: "List CounterStrikeSharp plugins.",
    category: "plugins",
    plugins: ["cssharp"],
    commands: { cs2: ["css_plugins list"] },
  },
  {
    id: "css-plugin-restart",
    label: "Restart CS# plugin",
    description: "Hot-reload one CounterStrikeSharp plugin.",
    category: "plugins",
    plugins: ["cssharp"],
    params: [{ name: "plugin", label: "Plugin", type: "token", placeholder: "CS2-SimpleAdmin" }],
    commands: { cs2: ["css_plugins restart {plugin}"] },
  },
  {
    id: "shutdown",
    label: "Shut down server",
    description: "Stop the dedicated server process. It will not come back unless a supervisor restarts it.",
    category: "server",
    danger: true,
    commands: ALL(["quit"]),
  },
];

// ---------------------------------------------------------------------------
// Player moderation templates per game and admin plugin.
// Placeholders: {userid} {name} {ip} {steamid} {minutes} {reason}
// ---------------------------------------------------------------------------

type ActionTemplates = Partial<Record<PlayerAction, string[]>>;

const VANILLA: Record<GameId, ActionTemplates> = {
  cs16: {
    kick: ['kick #{userid} "{reason}"'],
    ban: ["banid {minutes} #{userid} kick", "writeid"],
    banip: ["addip {minutes} {ip}", "writeip"],
  },
  css: {
    kick: ['kickid {userid} "{reason}"'],
    ban: ["banid {minutes} {userid} kick", "writeid"],
    banip: ["addip {minutes} {ip}", "writeip"],
  },
  cs2: {
    kick: ['kickid {userid} "{reason}"'],
    ban: ["banid {minutes} {userid}", "kickid {userid}", "writeid"],
  },
};

const PLUGIN_TEMPLATES: Record<Exclude<AdminPlugin, "none">, ActionTemplates> = {
  amxmodx: {
    kick: ['amx_kick #{userid} "{reason}"'],
    ban: ['amx_ban #{userid} {minutes} "{reason}"'],
    banip: ['amx_banip #{userid} {minutes} "{reason}"'],
    gag: ["amx_gag #{userid}"],
    ungag: ["amx_ungag #{userid}"],
  },
  sourcemod: {
    kick: ['sm_kick #{userid} "{reason}"'],
    ban: ['sm_ban #{userid} {minutes} "{reason}"'],
    banip: ['sm_banip #{userid} {minutes} "{reason}"'],
    mute: ["sm_mute #{userid}"],
    unmute: ["sm_unmute #{userid}"],
    gag: ["sm_gag #{userid}"],
    ungag: ["sm_ungag #{userid}"],
  },
  cssharp: {
    kick: ['css_kick #{userid} "{reason}"'],
    ban: ['css_ban #{userid} {minutes} "{reason}"'],
    mute: ['css_mute #{userid} {minutes} "{reason}"'],
    unmute: ['css_unmute "{name}"'],
    gag: ['css_gag #{userid} {minutes} "{reason}"'],
    ungag: ['css_ungag "{name}"'],
  },
};

/** Returns the commands for a moderation action, or undefined when the game/plugin can't do it. */
export function playerActionTemplates(
  game: GameId,
  plugin: AdminPlugin,
  action: PlayerAction,
): string[] | undefined {
  if (plugin !== "none") {
    const fromPlugin = PLUGIN_TEMPLATES[plugin][action];
    if (fromPlugin) return fromPlugin;
  }
  return VANILLA[game][action];
}

export function supportedPlayerActions(game: GameId, plugin: AdminPlugin): PlayerAction[] {
  const all: PlayerAction[] = ["kick", "ban", "banip", "mute", "unmute", "gag", "ungag"];
  return all.filter((a) => playerActionTemplates(game, plugin, a) !== undefined);
}

/** Whether a quick action is offered for a server's game and admin plugin. */
export function actionAvailable(action: QuickAction, game: GameId, plugin: AdminPlugin): boolean {
  return !!action.commands[game] && (!action.plugins || action.plugins.includes(plugin));
}

export function steamJoinUrl(host: string, port: number): string {
  return `steam://connect/${host}:${port}`;
}
