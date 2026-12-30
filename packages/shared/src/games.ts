import { PLAYER_ACTIONS, type AdminPlugin, type GameId, type PlayerAction } from "./types.js";
import { GAME_MODULES, type GameModule, type PlayerActionTemplates } from "./games/index.js";

/** @deprecated Use GameModule. Kept so older imports keep working. */
export type GameProfile = GameModule;

/** Every game module by id (see games/index.ts). */
export const GAMES: Record<GameId, GameModule> = GAME_MODULES;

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

/**
 * map: one map name · maps: up to 10 map names (space or comma separated) · path: a file path such as
 * a sound (letters, digits, _ - . /) · authid: a SteamID or an IPv4 address · ints: up to 10 numbers ·
 * player: a Minecraft-style player name (letters, digits, _ and .) · ip: an IPv4 address.
 */
export type ParamType = "map" | "maps" | "path" | "int" | "ints" | "text" | "select" | "workshop" | "token" | "authid" | "player" | "ip";

export interface ActionParam {
  name: string;
  label: string;
  type: ParamType;
  min?: number;
  max?: number;
  default?: string | number;
  options?: { value: string; label: string }[];
  /** Replaces `options` for specific games (e.g. group targets that only exist in some games). */
  optionsByGame?: Partial<Record<GameId, { value: string; label: string }[]>>;
  placeholder?: string;
}

export type ActionCategory = "map" | "match" | "bots" | "mode" | "server" | "players" | "plugins" | "admin" | "targets" | "chat" | "votes";

/** Categories shown on the "Admin plugin" tab (AMX Mod X / SourceMod) instead of Quick actions. */
export const ADMIN_PLUGIN_CATEGORIES: ActionCategory[] = ["admin", "targets", "chat", "votes"];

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
  /** Params that may be left empty (their placeholder disappears from the command). */
  optional?: string[];
}

/** Same commands on the three Counter-Strike games. */
const ALL = (cmds: string[]): Partial<Record<GameId, string[]>> => ({ cs16: cmds, css: cmds, cs2: cmds });
/** Same commands on every Source TCP game (CS:S, CS2, TF2, L4D2, Garry's Mod). */
const SRC = (cmds: string[]): Partial<Record<GameId, string[]>> => ({ css: cmds, cs2: cmds, tf2: cmds, l4d2: cmds, gmod: cmds });
/** Counter-Strike plus every other Source game. */
const GEN = (cmds: string[]): Partial<Record<GameId, string[]>> => ({ ...ALL(cmds), ...SRC(cmds) });
/** Games where SourceMod can run. */
const SM_GAMES: GameId[] = ["css", "cs2", "tf2", "l4d2", "gmod"];

/** The options of a select parameter for a game. */
export const paramOptions = (param: ActionParam, game: GameId): { value: string; label: string }[] =>
  param.optionsByGame?.[game] ?? param.options ?? [];


const MSG: ActionParam = { name: "message", label: "Message", type: "text", placeholder: "Round starts in 1 minute" };
const AMX_COLOR: ActionParam = {
  name: "color",
  label: "Colour",
  type: "select",
  default: "green",
  options: ["white", "red", "green", "blue", "yellow", "magenta", "cyan"].map((v) => ({ value: v, label: v })),
};
/** SourceMod group targets that make sense from the server console (no @me / @aim). */
const SM_GENERIC_TARGETS = [
  { value: "@all", label: "Everyone" },
  { value: "@alive", label: "Alive" },
  { value: "@dead", label: "Dead" },
  { value: "@humans", label: "Humans" },
  { value: "@bots", label: "Bots" },
];
const withTeamTargets = (game: GameId) => [SM_GENERIC_TARGETS[0]!, ...GAME_MODULES[game].groupTargets, ...SM_GENERIC_TARGETS.slice(1)];
const SM_TARGET: ActionParam = {
  name: "target",
  label: "Target",
  type: "select",
  default: "@all",
  options: SM_GENERIC_TARGETS,
  optionsByGame: Object.fromEntries(SM_GAMES.map((g) => [g, withTeamTargets(g)])),
};

const TEAM_OPTIONS = [
  { value: "", label: "Auto" },
  { value: "_ct", label: "CT" },
  { value: "_t", label: "T" },
];

const SHARED_ACTIONS: QuickAction[] = [
  {
    id: "changelevel",
    label: "Change map",
    description: "Load another map now.",
    category: "map",
    params: [{ name: "map", label: "Map", type: "map" }],
    commands: { ...GEN(["changelevel {map}"]), q3a: ["map {map}"] },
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
      tf2: ["mp_restartgame {seconds}"],
      q3a: ["map_restart"],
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
    commands: { ...GEN(['say "{message}"']), q3a: ['say "{message}"'], minecraft: ["say {message}"] },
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
    commands: { ...GEN(['sv_password "{password}"']), q3a: ['g_password "{password}"'] },
  },
  {
    id: "exec",
    label: "Exec config",
    description: "Run a .cfg file from the server cfg folder.",
    category: "server",
    params: [{ name: "file", label: "File", type: "map", placeholder: "server.cfg" }],
    commands: { ...GEN(["exec {file}"]), q3a: ["exec {file}"] },
  },
  // ------------------------------------------------------------------ plugin command sets
  {
    id: "meta-list",
    label: "Metamod plugins",
    description: "List Metamod plugins and their status.",
    category: "plugins",
    plugins: ["amxmodx", "sourcemod", "cssharp"],
    commands: GEN(["meta list"]),
  },
  {
    id: "meta-version",
    label: "Metamod version",
    description: "Show the Metamod build.",
    category: "plugins",
    plugins: ["amxmodx", "sourcemod", "cssharp"],
    commands: GEN(["meta version"]),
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
    commands: SRC(["sm plugins list"]),
  },
  {
    id: "sm-reload",
    label: "Reload SM plugin",
    description: "Reload one SourceMod plugin by file name.",
    category: "plugins",
    plugins: ["sourcemod"],
    params: [{ name: "plugin", label: "Plugin", type: "token", placeholder: "basecommands" }],
    commands: SRC(["sm plugins reload {plugin}"]),
  },
  {
    id: "sm-refresh",
    label: "Refresh SM plugins",
    description: "Load new plugins and unload removed ones.",
    category: "plugins",
    plugins: ["sourcemod"],
    commands: SRC(["sm plugins refresh"]),
  },
  {
    id: "sm-reload-admins",
    label: "Reload admins",
    description: "Reload SourceMod admins and overrides.",
    category: "plugins",
    plugins: ["sourcemod"],
    commands: SRC(["sm_reloadadmins"]),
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
    commands: { ...GEN(["quit"]), q3a: ["quit"] },
  },
  // ------------------------------------------------------------------ AMX Mod X (CS 1.6)
  // ------------------------------------------------------------------ Quake III Arena
  {
    id: "q3-gametype",
    label: "Game type",
    description: "Set g_gametype. Applies on the next map load.",
    category: "mode",
    params: [
      {
        name: "type",
        label: "Game type",
        type: "select",
        default: "0",
        options: [
          { value: "0", label: "Free for all" },
          { value: "1", label: "Tournament (1v1)" },
          { value: "3", label: "Team deathmatch" },
          { value: "4", label: "Capture the flag" },
        ],
      },
    ],
    commands: { q3a: ["g_gametype {type}"] },
  },
  {
    id: "q3-limits",
    label: "Time and frag limits",
    description: "Set timelimit (minutes) and fraglimit. 0 means no limit.",
    category: "match",
    params: [
      { name: "time", label: "Time limit", type: "int", min: 0, max: 999, default: 20 },
      { name: "frags", label: "Frag limit", type: "int", min: 0, max: 999, default: 25 },
    ],
    commands: { q3a: ["timelimit {time}", "fraglimit {frags}"] },
  },
  // ------------------------------------------------------------------ Minecraft
  { id: "mc-list", label: "List players", description: "Show who is online.", category: "players", commands: { minecraft: ["list"] } },
  {
    id: "mc-time",
    label: "Set time",
    description: "Set the time of day in the world.",
    category: "server",
    params: [{ name: "time", label: "Time", type: "select", default: "day", options: ["day", "noon", "night", "midnight"].map((v) => ({ value: v, label: v })) }],
    commands: { minecraft: ["time set {time}"] },
  },
  {
    id: "mc-weather",
    label: "Set weather",
    description: "Clear the sky, or make it rain or storm.",
    category: "server",
    params: [{ name: "weather", label: "Weather", type: "select", default: "clear", options: ["clear", "rain", "thunder"].map((v) => ({ value: v, label: v })) }],
    commands: { minecraft: ["weather {weather}"] },
  },
  {
    id: "mc-difficulty",
    label: "Difficulty",
    description: "Change the world difficulty.",
    category: "server",
    params: [{ name: "level", label: "Difficulty", type: "select", default: "normal", options: ["peaceful", "easy", "normal", "hard"].map((v) => ({ value: v, label: v })) }],
    commands: { minecraft: ["difficulty {level}"] },
  },
  {
    id: "mc-gamemode",
    label: "Game mode of a player",
    description: "Switch one player to survival, creative, adventure or spectator.",
    category: "mode",
    params: [
      { name: "mode", label: "Mode", type: "select", default: "survival", options: ["survival", "creative", "adventure", "spectator"].map((v) => ({ value: v, label: v })) },
      { name: "player", label: "Player", type: "player", placeholder: "Steve" },
    ],
    commands: { minecraft: ["gamemode {mode} {player}"] },
  },
  { id: "mc-save", label: "Save world", description: "save-all: write the world to disk now.", category: "server", commands: { minecraft: ["save-all"] } },
  {
    id: "mc-whitelist-add",
    label: "Whitelist: add",
    description: "Allow a player to join when the whitelist is on.",
    category: "players",
    params: [{ name: "player", label: "Player", type: "player", placeholder: "Steve" }],
    commands: { minecraft: ["whitelist add {player}"] },
  },
  {
    id: "mc-whitelist-remove",
    label: "Whitelist: remove",
    description: "Take a player off the whitelist.",
    category: "players",
    params: [{ name: "player", label: "Player", type: "player", placeholder: "Steve" }],
    commands: { minecraft: ["whitelist remove {player}"] },
  },
  { id: "mc-whitelist-list", label: "Whitelist: show", description: "List the whitelisted players.", category: "players", commands: { minecraft: ["whitelist list"] } },
  {
    id: "mc-whitelist-switch",
    label: "Whitelist: on or off",
    description: "Turn the whitelist on or off.",
    category: "players",
    params: [{ name: "state", label: "State", type: "select", default: "on", options: ["on", "off"].map((v) => ({ value: v, label: v })) }],
    commands: { minecraft: ["whitelist {state}"] },
  },
  {
    id: "mc-op",
    label: "Operator: give",
    description: "Make a player a server operator.",
    category: "players",
    danger: true,
    params: [{ name: "player", label: "Player", type: "player", placeholder: "Steve" }],
    commands: { minecraft: ["op {player}"] },
  },
  {
    id: "mc-deop",
    label: "Operator: remove",
    description: "Remove operator rights from a player.",
    category: "players",
    params: [{ name: "player", label: "Player", type: "player", placeholder: "Steve" }],
    commands: { minecraft: ["deop {player}"] },
  },
  {
    id: "mc-pardon",
    label: "Pardon a player",
    description: "Lift the ban of a player.",
    category: "players",
    params: [{ name: "player", label: "Player", type: "player", placeholder: "Steve" }],
    commands: { minecraft: ["pardon {player}"] },
  },
  {
    id: "mc-ban-ip",
    label: "Ban an IP address",
    description: "ban-ip: block an IPv4 address.",
    category: "players",
    danger: true,
    params: [{ name: "ip", label: "IP address", type: "ip", placeholder: "203.0.113.7" }],
    commands: { minecraft: ["ban-ip {ip}"] },
  },
  {
    id: "mc-pardon-ip",
    label: "Pardon an IP address",
    description: "pardon-ip: unblock an IPv4 address.",
    category: "players",
    params: [{ name: "ip", label: "IP address", type: "ip", placeholder: "203.0.113.7" }],
    commands: { minecraft: ["pardon-ip {ip}"] },
  },
  ...amx([
    { id: "amx-who", label: "Who is on", description: "amx_who: players with their admin flags.", category: "admin", commands: ["amx_who"] },
    { id: "amx-pause", label: "Pause / unpause", description: "amx_pause: toggles the game pause.", category: "admin", commands: ["amx_pause"] },
    {
      id: "amx-addban",
      label: "Add ban",
      description: "amx_addban: bans a SteamID or IP that is not connected.",
      category: "admin",
      danger: true,
      params: [
        { name: "target", label: "SteamID or IP", type: "authid", placeholder: "STEAM_0:1:12345" },
        { name: "minutes", label: "Minutes (0 = permanent)", type: "int", min: 0, max: 525600, default: 0 },
        { name: "reason", label: "Reason", type: "text", default: "Banned by admin" },
      ],
      commands: ['amx_addban "{target}" {minutes} "{reason}"'],
    },
    {
      id: "amx-unban",
      label: "Unban",
      description: "amx_unban: lifts a SteamID or IP ban.",
      category: "admin",
      params: [{ name: "target", label: "SteamID or IP", type: "authid", placeholder: "STEAM_0:1:12345" }],
      commands: ['amx_unban "{target}"'],
    },
    {
      id: "amx-leave",
      label: "Kick untagged",
      description: "amx_leave: kicks every player not wearing one of these clan tags.",
      category: "admin",
      danger: true,
      params: [{ name: "tags", label: "Tags (space separated)", type: "text", placeholder: "[LAN] [ORG]" }],
      commands: ["amx_leave {tags}"],
    },
    {
      id: "amx-cvar",
      label: "Cvar",
      description: "amx_cvar: reads a cvar, or sets it when a value is given.",
      category: "admin",
      optional: ["value"],
      params: [
        { name: "cvar", label: "Cvar", type: "token", placeholder: "mp_timelimit" },
        { name: "value", label: "Value (empty = read)", type: "text" },
      ],
      commands: ['amx_cvar {cvar} "{value}"'],
    },
    {
      id: "amx-cfg",
      label: "Execute cfg",
      description: "amx_cfg: runs a config file from the server.",
      category: "admin",
      params: [{ name: "file", label: "File", type: "path", placeholder: "server.cfg" }],
      commands: ["amx_cfg {file}"],
    },
    {
      id: "amx-pausecfg",
      label: "Plugin pause config",
      description: "amx_pausecfg: manages which plugins stay paused.",
      category: "admin",
      params: [
        {
          name: "op",
          label: "Operation",
          type: "select",
          default: "list",
          options: ["list", "on", "off", "stop", "pause", "enable", "save", "clear"].map((v) => ({ value: v, label: v })),
        },
      ],
      commands: ["amx_pausecfg {op}"],
    },
    {
      id: "amx-amxx",
      label: "AMXX info",
      description: "amxx version / modules / plugins / cvars / cmds.",
      category: "admin",
      params: [
        { name: "what", label: "Show", type: "select", default: "version", options: ["version", "modules", "plugins", "cvars", "cmds"].map((v) => ({ value: v, label: v })) },
      ],
      commands: ["amxx {what}"],
    },
    { id: "amx-say", label: "Say to all", description: "amx_say: chat message to everyone.", category: "chat", params: [MSG], commands: ['amx_say "{message}"'] },
    { id: "amx-chat", label: "Message admins", description: "amx_chat: private message to the admins only.", category: "chat", params: [MSG], commands: ['amx_chat "{message}"'] },
    {
      id: "amx-tsay",
      label: "HUD message (left)",
      description: "amx_tsay: coloured message on the left of the screen.",
      category: "chat",
      params: [AMX_COLOR, MSG],
      commands: ['amx_tsay {color} "{message}"'],
    },
    {
      id: "amx-csay",
      label: "HUD message (centre)",
      description: "amx_csay: coloured message in the centre of the screen.",
      category: "chat",
      params: [AMX_COLOR, MSG],
      commands: ['amx_csay {color} "{message}"'],
    },
    {
      id: "amx-votemap",
      label: "Map vote",
      description: "amx_votemap: players vote between up to 4 maps.",
      category: "votes",
      params: [{ name: "maps", label: "Maps", type: "maps", placeholder: "de_dust2 de_inferno de_nuke" }],
      commands: ["amx_votemap {maps}"],
    },
    {
      id: "amx-vote",
      label: "Custom vote",
      description: "amx_vote: a question with two answers.",
      category: "votes",
      params: [
        { name: "question", label: "Question", type: "text", placeholder: "Overtime?" },
        { name: "a1", label: "Answer 1", type: "text", default: "Yes" },
        { name: "a2", label: "Answer 2", type: "text", default: "No" },
      ],
      commands: ['amx_vote "{question}" "{a1}" "{a2}"'],
    },
    { id: "amx-cancelvote", label: "Cancel vote", description: "amx_cancelvote: stops the vote in progress.", category: "votes", commands: ["amx_cancelvote"] },
  ]),
  // ------------------------------------------------------------------ SourceMod (CS:S, CS2)
  ...sm([
    { id: "sm-who", label: "Who is on", description: "sm_who: players and their admin access.", category: "admin", commands: ["sm_who"] },
    {
      id: "sm-help",
      label: "Admin commands",
      description: "sm_help: lists the admin commands, or searches them.",
      category: "admin",
      optional: ["search"],
      params: [{ name: "search", label: "Search (optional)", type: "token", placeholder: "ban" }],
      commands: ["sm_help {search}"],
    },
    { id: "sm-map", label: "Change map (SM)", description: "sm_map: changes the map with a SourceMod countdown.", category: "admin", params: [{ name: "map", label: "Map", type: "map" }], commands: ["sm_map {map}"] },
    {
      id: "sm-execcfg",
      label: "Execute cfg",
      description: "sm_execcfg: runs a config file (extension needed).",
      category: "admin",
      params: [{ name: "file", label: "File", type: "path", placeholder: "sourcemod/sm_warmode_on.cfg" }],
      commands: ["sm_execcfg {file}"],
    },
    {
      id: "sm-cvar",
      label: "Cvar",
      description: "sm_cvar: reads a cvar, or sets it when a value is given.",
      category: "admin",
      optional: ["value"],
      params: [
        { name: "cvar", label: "Cvar", type: "token", placeholder: "mp_friendlyfire" },
        { name: "value", label: "Value (empty = read)", type: "text" },
      ],
      commands: ['sm_cvar {cvar} "{value}"'],
    },
    { id: "sm-resetcvar", label: "Reset cvar", description: "sm_resetcvar: back to the default value.", category: "admin", params: [{ name: "cvar", label: "Cvar", type: "token" }], commands: ["sm_resetcvar {cvar}"] },
    {
      id: "sm-addban",
      label: "Add ban (SteamID)",
      description: "sm_addban: bans a SteamID that is not connected.",
      category: "admin",
      danger: true,
      params: [
        { name: "minutes", label: "Minutes (0 = permanent)", type: "int", min: 0, max: 525600, default: 0 },
        { name: "target", label: "SteamID", type: "authid", placeholder: "STEAM_1:1:12345" },
        { name: "reason", label: "Reason", type: "text", default: "Banned by admin" },
      ],
      commands: ['sm_addban {minutes} "{target}" "{reason}"'],
    },
    {
      id: "sm-banip",
      label: "Ban IP",
      description: "sm_banip: bans an IP address, connected or not.",
      category: "admin",
      danger: true,
      params: [
        { name: "target", label: "IP", type: "authid", placeholder: "203.0.113.7" },
        { name: "minutes", label: "Minutes (0 = permanent)", type: "int", min: 0, max: 525600, default: 0 },
        { name: "reason", label: "Reason", type: "text", default: "Banned by admin" },
      ],
      commands: ['sm_banip "{target}" {minutes} "{reason}"'],
    },
    {
      id: "sm-unban",
      label: "Unban",
      description: "sm_unban: lifts a SteamID or IP ban.",
      category: "admin",
      params: [{ name: "target", label: "SteamID or IP", type: "authid" }],
      commands: ['sm_unban "{target}"'],
    },
    {
      id: "sm-group",
      label: "Group action",
      description: "Slay, beacon, burn, mute or gag a whole group at once.",
      category: "targets",
      danger: true,
      params: [
        SM_TARGET,
        {
          name: "op",
          label: "Action",
          type: "select",
          default: "beacon",
          options: [
            { value: "beacon", label: "Beacon" },
            { value: "slay", label: "Slay" },
            { value: "burn", label: "Burn" },
            { value: "mute", label: "Mute voice" },
            { value: "unmute", label: "Unmute voice" },
            { value: "gag", label: "Gag chat" },
            { value: "ungag", label: "Ungag chat" },
            { value: "silence", label: "Silence (gag + mute)" },
            { value: "unsilence", label: "Unsilence" },
          ],
        },
      ],
      commands: ["sm_{op} {target}"],
    },
    {
      id: "sm-group-slap",
      label: "Group slap",
      description: "sm_slap on a whole group, with optional damage.",
      category: "targets",
      params: [SM_TARGET, { name: "damage", label: "Damage", type: "int", min: 0, max: 100, default: 0 }],
      commands: ["sm_slap {target} {damage}"],
    },
    {
      id: "sm-play",
      label: "Play sound",
      description: "sm_play: plays a sound file to a group.",
      category: "targets",
      params: [SM_TARGET, { name: "file", label: "Sound file", type: "path", placeholder: "ambient/misc/brass_bell_c.wav" }],
      commands: ["sm_play {target} {file}"],
    },
    { id: "sm-say", label: "Say to all", description: "sm_say: chat message to everyone.", category: "chat", params: [MSG], commands: ['sm_say "{message}"'] },
    { id: "sm-chat", label: "Message admins", description: "sm_chat: message to the admins only.", category: "chat", params: [MSG], commands: ['sm_chat "{message}"'] },
    { id: "sm-csay", label: "Centre message", description: "sm_csay: message in the centre of the screen.", category: "chat", params: [MSG], commands: ['sm_csay "{message}"'] },
    { id: "sm-hsay", label: "Hint box", description: "sm_hsay: message in the hint box at the bottom.", category: "chat", params: [MSG], commands: ['sm_hsay "{message}"'] },
    { id: "sm-msay", label: "Menu panel", description: "sm_msay: message shown as a menu panel.", category: "chat", params: [MSG], commands: ['sm_msay "{message}"'] },
    {
      id: "sm-tsay",
      label: "Top-left message",
      description: "sm_tsay: coloured message at the top left.",
      category: "chat",
      params: [
        {
          name: "color",
          label: "Colour",
          type: "select",
          default: "white",
          options: ["white", "red", "green", "blue", "yellow", "purple", "cyan", "orange", "pink", "olive", "lime", "violet", "lightblue"].map((v) => ({ value: v, label: v })),
        },
        MSG,
      ],
      commands: ['sm_tsay {color} "{message}"'],
    },
    {
      id: "sm-vote",
      label: "Custom vote",
      description: "sm_vote: a question with up to three answers (Yes/No when left as is).",
      category: "votes",
      optional: ["a3"],
      params: [
        { name: "question", label: "Question", type: "text", placeholder: "Overtime?" },
        { name: "a1", label: "Answer 1", type: "text", default: "Yes" },
        { name: "a2", label: "Answer 2", type: "text", default: "No" },
        { name: "a3", label: "Answer 3 (optional)", type: "text" },
      ],
      commands: ['sm_vote "{question}" "{a1}" "{a2}" "{a3}"'],
    },
    {
      id: "sm-votemap",
      label: "Map vote",
      description: "sm_votemap: players vote between several maps.",
      category: "votes",
      params: [{ name: "maps", label: "Maps", type: "maps", placeholder: "de_dust2 de_inferno de_nuke" }],
      commands: ["sm_votemap {maps}"],
    },
    {
      id: "sm-votegravity",
      label: "Gravity vote",
      description: "sm_votegravity: players pick a gravity value.",
      category: "votes",
      params: [{ name: "values", label: "Values", type: "ints", placeholder: "800 400 200" }],
      commands: ["sm_votegravity {values}"],
    },
    { id: "sm-voteff", label: "Friendly fire vote", description: "sm_voteff: vote to toggle mp_friendlyfire.", category: "votes", commands: ["sm_voteff"] },
    { id: "sm-votealltalk", label: "All-talk vote", description: "sm_votealltalk: vote to toggle sv_alltalk.", category: "votes", commands: ["sm_votealltalk"] },
    { id: "sm-cancelvote", label: "Cancel vote", description: "sm_cancelvote: stops the vote in progress.", category: "votes", commands: ["sm_cancelvote"] },
  ]),
];

/** Every quick action, with the commands each game module adds through its `quick` table. */
export const QUICK_ACTIONS: QuickAction[] = SHARED_ACTIONS.map((a) => {
  const added = Object.values(GAME_MODULES).filter((m) => m.quick[a.id]).map((m) => [m.id, m.quick[a.id]!] as const);
  return added.length ? { ...a, commands: { ...a.commands, ...Object.fromEntries(added) } } : a;
});

/** A quick action for AMX Mod X (CS 1.6 only). */
function amx(list: (Omit<QuickAction, "commands" | "plugins"> & { commands: string[] })[]): QuickAction[] {
  return list.map((a) => ({ ...a, plugins: ["amxmodx"], commands: { cs16: a.commands } }));
}
/** A quick action for SourceMod (every Source game; team targets come from the game module). */
function sm(list: (Omit<QuickAction, "commands" | "plugins"> & { commands: string[] })[]): QuickAction[] {
  return list.map((a) => ({ ...a, plugins: ["sourcemod"], commands: SRC(a.commands) }));
}


// ---------------------------------------------------------------------------
// Player moderation templates per game and admin plugin.
// Placeholders: {userid} {name} {ip} {steamid} {minutes} {reason} {damage} {seconds} {message} {newname}
// ---------------------------------------------------------------------------

type ActionTemplates = PlayerActionTemplates;

const PLUGIN_TEMPLATES: Record<Exclude<AdminPlugin, "none">, ActionTemplates> = {
  amxmodx: {
    kick: ['amx_kick #{userid} "{reason}"'],
    ban: ['amx_ban #{userid} {minutes} "{reason}"'],
    banip: ['amx_banip #{userid} {minutes} "{reason}"'],
    gag: ["amx_gag #{userid}"],
    ungag: ["amx_ungag #{userid}"],
    slay: ["amx_slay #{userid}"],
    slap: ["amx_slap #{userid} {damage}"],
    psay: ['amx_psay #{userid} "{message}"'],
    votekick: ["amx_votekick #{userid}"],
    voteban: ["amx_voteban #{userid}"],
  },
  sourcemod: {
    kick: ['sm_kick #{userid} "{reason}"'],
    ban: ['sm_ban #{userid} {minutes} "{reason}"'],
    banip: ['sm_banip #{userid} {minutes} "{reason}"'],
    mute: ["sm_mute #{userid}"],
    unmute: ["sm_unmute #{userid}"],
    gag: ["sm_gag #{userid}"],
    ungag: ["sm_ungag #{userid}"],
    silence: ["sm_silence #{userid}"],
    unsilence: ["sm_unsilence #{userid}"],
    slay: ["sm_slay #{userid}"],
    slap: ["sm_slap #{userid} {damage}"],
    burn: ["sm_burn #{userid} {seconds}"],
    beacon: ["sm_beacon #{userid}"],
    rename: ['sm_rename #{userid} "{newname}"'],
    psay: ['sm_psay #{userid} "{message}"'],
    votekick: ['sm_votekick #{userid} "{reason}"'],
    voteban: ['sm_voteban #{userid} "{reason}"'],
    voteslay: ["sm_voteslay #{userid}"],
    voteburn: ["sm_voteburn #{userid}"],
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
  return GAME_MODULES[game].moderation[action];
}

export function supportedPlayerActions(game: GameId, plugin: AdminPlugin): PlayerAction[] {
  return PLAYER_ACTIONS.filter((a) => playerActionTemplates(game, plugin, a) !== undefined);
}

/** Whether a quick action is offered for a server's game and admin plugin. */
/** Whether the action's commands can be filled in for this player (some need an id or an address the server didn't give). */
export function actionFitsPlayer(game: GameId, plugin: AdminPlugin, action: PlayerAction, p: { userId: number | null; steamId: string | null; ip: string | null }): boolean {
  const text = playerActionTemplates(game, plugin, action)?.join(" ") ?? "";
  if (!text) return false;
  return !(text.includes("{userid}") && p.userId === null) && !(/\{(steamid|guid)\}/.test(text) && !p.steamId) && !(text.includes("{ip}") && !p.ip);
}

export function actionAvailable(action: QuickAction, game: GameId, plugin: AdminPlugin): boolean {
  return !!action.commands[game] && (!action.plugins || action.plugins.includes(plugin));
}

/** steam://connect link. Only Steam games have a join link, see joinUrl() in games/index.ts. */
export function steamJoinUrl(host: string, port: number): string {
  return `steam://connect/${host}:${port}`;
}
