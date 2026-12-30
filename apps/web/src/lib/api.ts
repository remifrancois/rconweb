import type {
  Appearance,
  AuditEntry,
  CommandResult,
  GameProfile,
  AdminPlugin,
  PlayerAction,
  PlayerActionInput,
  PlayersResult,
  QuickAction,
  Role,
  RoleInfo,
  RoleInput,
  Theme,
  ThemeInput,
  ServerConfig,
  ServerInput,
  ServerStatus,
  User,
  BanEntry,
  BuiltinPreset,
  ChatMessage,
  GameId,
  Integrations,
  LiveState,
  MatchSettings,
  MatchState,
  PresetRecord,
  SavedMessage,
  Schedule,
  LanEvent,
  LanPlayer,
  LaunchPlan,
  MapResult,
  PlayerStats,
  RankSummary,
  TournamentRecord,
  WeaponStats,
  PluginRow,
  Webhook,
  WebhookEvent,
  ScanNetwork,
  ScanRequest,
  ScanResponse,
} from "@rcon/shared";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let sessionLost: () => void = () => undefined;
/** Called when a request finds the session gone (expired, signed out elsewhere, account removed). */
export const onSessionLost = (fn: () => void) => {
  sessionLost = fn;
};

export const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === "1";

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  if (STATIC_DEMO) {
    // Code-split: the snapshot is only bundled in the static demo build.
    const { mockRequest, MockError } = await import("../demo/mock");
    try {
      return (await mockRequest(method, url, body)) as T;
    } catch (e) {
      if (e instanceof MockError) throw new ApiError(e.message, e.status);
      throw e;
    }
  }
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (res.ok) throw new ApiError("The panel sent an unreadable answer", res.status);
    // A proxy's HTML error page: fall back to the status line.
  }
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/auth/")) sessionLost();
    const msg = (data as { error?: string } | null)?.error ?? `${res.status} ${res.statusText}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export type ServerView = ServerConfig & { status: ServerStatus | null; playerActions: PlayerAction[] };

export interface Meta {
  games: Record<string, GameProfile>;
  plugins: Record<AdminPlugin, string>;
  quickActions: QuickAction[];
}

export interface PluginAction {
  action: string;
  target?: string;
  message?: { text: string; color: "white" | "red" | "green" | "blue" | "yellow" | "magenta" | "cyan"; position: "center" | "top" };
}

export type TournamentInput = Pick<TournamentRecord, "name" | "game" | "format" | "teams" | "options" | "settings" | "lanEventId">;

export interface LanWall {
  event: LanEvent;
  checkedIn: number;
  players: number;
  servers: { id: number; name: string; game: GameId; status: ServerStatus | null; match: MatchState | null; scoreCT: number; scoreT: number }[];
  tournaments: TournamentRecord[];
}

export interface AuthState {
  setupRequired: boolean;
  /** The panel can be reached by others: the first account needs the code printed in its log. */
  setupCodeRequired?: boolean;
  /** Present only when the panel runs in demo mode. */
  demo?: { username: string; role: Role | null }[];
  user: User | null;
}

export const api = {
  authState: () => request<AuthState>("GET", "/api/auth/state"),
  setup: (username: string, password: string, code?: string) => request<{ user: User }>("POST", "/api/auth/setup", { username, password, code }),
  login: (username: string, password: string) => request<{ user: User }>("POST", "/api/auth/login", { username, password }),
  demoLogin: (username?: string) => request<{ user: User }>("POST", "/api/auth/demo", username ? { username } : {}),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),
  changePassword: (currentPassword: string, newPassword: string) => request<{ ok: true }>("POST", "/api/auth/password", { currentPassword, newPassword }),

  meta: () => request<Meta>("GET", "/api/meta"),

  servers: () => request<ServerView[]>("GET", "/api/servers"),
  server: (id: number) => request<ServerView>("GET", `/api/servers/${id}`),
  createServer: (input: ServerInput) => request<ServerConfig>("POST", "/api/servers", input),
  updateServer: (id: number, input: ServerInput) => request<ServerConfig>("PUT", `/api/servers/${id}`, input),
  deleteServer: (id: number) => request<{ ok: true }>("DELETE", `/api/servers/${id}`),
  refresh: (id: number) => request<ServerStatus>("POST", `/api/servers/${id}/refresh`, {}),
  players: (id: number) => request<PlayersResult>("GET", `/api/servers/${id}/players`),
  maps: (id: number) => request<{ maps: string[] }>("GET", `/api/servers/${id}/maps`),
  command: (id: number, command: string) => request<CommandResult>("POST", `/api/servers/${id}/command`, { command }),
  action: (id: number, actionId: string, params: Record<string, unknown>) =>
    request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${id}/action`, { actionId, params }),
  playerAction: (id: number, input: PlayerActionInput) =>
    request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${id}/player-action`, input),
  broadcast: (serverIds: number[], command: string) =>
    request<{ results: CommandResult[] }>("POST", "/api/broadcast", { serverIds, command }),

  integrations: () => request<Integrations>("GET", "/api/integrations"),

  presets: () => request<{ builtin: BuiltinPreset[]; saved: PresetRecord[] }>("GET", "/api/presets"),
  createPreset: (p: { name: string; description: string; game: GameId; body: string }) => request<PresetRecord>("POST", "/api/presets", p),
  updatePreset: (id: number, p: { name: string; description: string; game: GameId; body: string }) => request<PresetRecord>("PUT", `/api/presets/${id}`, p),
  deletePreset: (id: number) => request<{ ok: true }>("DELETE", `/api/presets/${id}`),
  applyPreset: (serverId: number, presetId: string) =>
    request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${serverId}/preset`, { presetId }),

  setLogs: (serverId: number, enabled: boolean) =>
    request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${serverId}/logs`, { enabled }),
  live: (serverId: number) => request<LiveState>("GET", `/api/servers/${serverId}/live`),
  chat: (opts: { serverId?: number; q?: string; limit?: number; beforeId?: number }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(opts)) if (v !== undefined && v !== "") p.set(k, String(v));
    return request<ChatMessage[]>("GET", `/api/chat?${p}`);
  },
  say: (serverId: number, message: string) => request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${serverId}/say`, { message }),

  match: (serverId: number) => request<MatchState | null>("GET", `/api/servers/${serverId}/match`),
  startMatch: (serverId: number, s: MatchSettings) => request<MatchState>("POST", `/api/servers/${serverId}/match`, s),
  matchControl: (serverId: number, action: "force-start" | "pause" | "unpause" | "end" | "go-live" | "swap") =>
    request<MatchState>("POST", `/api/servers/${serverId}/match/${action}`, {}),
  matches: () => request<(MatchState & { serverName: string | null })[]>("GET", "/api/matches"),

  messages: () => request<SavedMessage[]>("GET", "/api/messages"),
  createMessage: (m: Omit<SavedMessage, "id" | "lastSentAt">) => request<SavedMessage>("POST", "/api/messages", m),
  updateMessage: (id: number, m: Omit<SavedMessage, "id" | "lastSentAt">) => request<SavedMessage>("PUT", `/api/messages/${id}`, m),
  deleteMessage: (id: number) => request<{ ok: true }>("DELETE", `/api/messages/${id}`),
  sendMessage: (id: number, serverIds?: number[]) =>
    request<{ results: { serverId: number; ok: boolean }[] }>("POST", `/api/messages/${id}/send`, { serverIds }),

  schedules: () => request<Schedule[]>("GET", "/api/schedules"),
  createSchedule: (s: Omit<Schedule, "id" | "lastRunAt">) => request<Schedule>("POST", "/api/schedules", s),
  updateSchedule: (id: number, s: Omit<Schedule, "id" | "lastRunAt">) => request<Schedule>("PUT", `/api/schedules/${id}`, s),
  deleteSchedule: (id: number) => request<{ ok: true }>("DELETE", `/api/schedules/${id}`),
  runSchedule: (id: number) => request<{ results: { serverId: number; ok: boolean }[] }>("POST", `/api/schedules/${id}/run`, {}),

  bans: (serverId: number) => request<BanEntry[]>("GET", `/api/servers/${serverId}/bans`),
  unban: (serverId: number, kind: "id" | "ip", value: string) =>
    request<{ ok: boolean; results: CommandResult[] }>("POST", `/api/servers/${serverId}/unban`, { kind, value }),

  tournaments: () => request<TournamentRecord[]>("GET", "/api/tournaments"),
  tournament: (id: number) => request<TournamentRecord>("GET", `/api/tournaments/${id}`),
  createTournament: (t: TournamentInput) => request<TournamentRecord>("POST", "/api/tournaments", t),
  updateTournament: (id: number, t: TournamentInput) => request<TournamentRecord>("PUT", `/api/tournaments/${id}`, t),
  deleteTournament: (id: number) => request<{ ok: true }>("DELETE", `/api/tournaments/${id}`),
  startTournament: (id: number) => request<TournamentRecord>("POST", `/api/tournaments/${id}/start`, {}),
  resetTournament: (id: number) => request<TournamentRecord>("POST", `/api/tournaments/${id}/reset`, {}),
  vetoStart: (id: number, mid: string) => request<TournamentRecord>("POST", `/api/tournaments/${id}/matches/${mid}/veto/start`, {}),
  veto: (id: number, mid: string, team: 0 | 1, map: string) => request<TournamentRecord>("POST", `/api/tournaments/${id}/matches/${mid}/veto`, { team, map }),
  launchPlan: (id: number, mid: string, o: { serverId?: number; map?: string }) => {
    const p = new URLSearchParams();
    if (o.serverId) p.set("serverId", String(o.serverId));
    if (o.map) p.set("map", o.map);
    return request<LaunchPlan>("GET", `/api/tournaments/${id}/matches/${mid}/plan?${p}`);
  },
  launch: (id: number, mid: string, o: { serverId?: number; map?: string }) =>
    request<{ plan: LaunchPlan; match: MatchState }>("POST", `/api/tournaments/${id}/matches/${mid}/launch`, o),
  mapResult: (id: number, mid: string, r: { map: string; score1: number; score2: number }) =>
    request<TournamentRecord>("POST", `/api/tournaments/${id}/matches/${mid}/map-result`, r),
  seriesResult: (id: number, mid: string, maps: MapResult[]) => request<TournamentRecord>("POST", `/api/tournaments/${id}/matches/${mid}/result`, { maps }),

  lanEvents: () => request<LanEvent[]>("GET", "/api/lan"),
  lanEvent: (id: number) => request<LanEvent>("GET", `/api/lan/${id}`),
  createLan: (e: Omit<LanEvent, "id" | "createdAt">) => request<LanEvent>("POST", "/api/lan", e),
  updateLan: (id: number, e: Omit<LanEvent, "id" | "createdAt">) => request<LanEvent>("PUT", `/api/lan/${id}`, e),
  deleteLan: (id: number) => request<{ ok: true }>("DELETE", `/api/lan/${id}`),
  lanPlayers: (id: number) => request<LanPlayer[]>("GET", `/api/lan/${id}/players`),
  addLanPlayers: (id: number, players: Pick<LanPlayer, "name" | "steamId" | "team" | "seat">[]) => request<{ added: number }>("POST", `/api/lan/${id}/players`, { players }),
  checkIn: (pid: number, checkedIn: boolean) => request<LanPlayer>("POST", `/api/lan/players/${pid}/checkin`, { checkedIn }),
  deleteLanPlayer: (pid: number) => request<{ ok: true }>("DELETE", `/api/lan/players/${pid}`),
  lanBulk: (id: number, body: { action: "command" | "preset" | "logs-on" | "restart" | "say"; command?: string; presetId?: string }) =>
    request<{ results: { serverId: number; ok: boolean; error?: string }[] }>("POST", `/api/lan/${id}/bulk`, body),
  lanWall: (id: number) => request<LanWall>("GET", `/api/lan/${id}/wall`),

  webhooks: () => request<{ webhooks: Webhook[]; events: WebhookEvent[] }>("GET", "/api/webhooks"),
  createWebhook: (w: { name: string; kind: Webhook["kind"]; url: string; events: WebhookEvent[]; enabled: boolean }) => request<Webhook>("POST", "/api/webhooks", w),
  updateWebhook: (id: number, w: { name: string; kind: Webhook["kind"]; url?: string; events: WebhookEvent[]; enabled: boolean }) => request<Webhook>("PUT", `/api/webhooks/${id}`, w),
  deleteWebhook: (id: number) => request<{ ok: true }>("DELETE", `/api/webhooks/${id}`),
  testWebhook: (id: number) => request<{ ok: boolean }>("POST", `/api/webhooks/${id}/test`, {}),

  rank: (o: { serverId?: number; q?: string; sort?: string; limit?: number; offset?: number }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
    return request<{ rows: PlayerStats[]; total: number }>("GET", `/api/rank?${p}`);
  },
  rankSummary: (serverId = 0) => request<RankSummary>("GET", `/api/rank/summary?serverId=${serverId}`),
  rankPlayer: (steamId: string, serverId = 0) =>
    request<PlayerStats & { total: number; weapons: WeaponStats[] }>("GET", `/api/rank/player/${encodeURIComponent(steamId)}?serverId=${serverId}`),
  rankChat: (serverId: number) => request<{ enabled: boolean }>("GET", `/api/servers/${serverId}/rank-chat`),
  setRankChat: (serverId: number, enabled: boolean) => request<{ enabled: boolean }>("POST", `/api/servers/${serverId}/rank-chat`, { enabled }),
  resetRank: (serverId?: number) => request<{ ok: true }>("DELETE", `/api/rank${serverId ? `?serverId=${serverId}` : ""}`),

  cvars: (serverId: number) => request<{ values: Record<string, string> }>("GET", `/api/servers/${serverId}/cvars`),
  setCvar: (serverId: number, name: string, value: number | boolean) =>
    request<{ ok: boolean; name: string; value: string; error?: string }>("POST", `/api/servers/${serverId}/cvar`, { name, value }),
  plugins: (serverId: number, kind: "meta" | "amxx") => request<{ raw: string; rows: PluginRow[] }>("GET", `/api/servers/${serverId}/plugins/${kind}`),
  pluginAction: (serverId: number, kind: "meta" | "amxx", a: PluginAction) =>
    request<{ ok: boolean; command: string; output: string; error?: string }>("POST", `/api/servers/${serverId}/plugins/${kind}`, a),

  audit: (limit = 200) => request<AuditEntry[]>("GET", `/api/audit?limit=${limit}`),

  scanNetworks: () => request<ScanNetwork[]>("GET", "/api/scan/networks"),
  scan: (r: ScanRequest) => request<ScanResponse>("POST", "/api/scan", r),

  appearance: () => request<Appearance>("GET", "/api/appearance"),
  setDefaultTheme: (id: string) => request<Appearance>("PUT", "/api/appearance/default", { id }),
  createTheme: (input: ThemeInput) => request<Theme>("POST", "/api/appearance/themes", input),
  updateTheme: (id: string, input: ThemeInput) => request<Theme>("PUT", `/api/appearance/themes/${id}`, input),
  deleteTheme: (id: string) => request<{ ok: true }>("DELETE", `/api/appearance/themes/${id}`),

  roles: () => request<RoleInfo[]>("GET", "/api/roles"),
  createRole: (input: RoleInput) => request<RoleInfo>("POST", "/api/roles", input),
  updateRole: (id: string, input: RoleInput) => request<RoleInfo>("PUT", `/api/roles/${id}`, input),
  deleteRole: (id: string) => request<{ ok: true }>("DELETE", `/api/roles/${id}`),

  users: () => request<User[]>("GET", "/api/users"),
  createUser: (username: string, password: string, role: Role) => request<User>("POST", "/api/users", { username, password, role }),
  updateUser: (id: number, fields: { role?: Role; password?: string }) => request<User>("PUT", `/api/users/${id}`, fields),
  deleteUser: (id: number) => request<{ ok: true }>("DELETE", `/api/users/${id}`),
};
