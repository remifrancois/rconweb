import type {
  AuditEntry,
  CommandResult,
  GameProfile,
  AdminPlugin,
  PlayerAction,
  PlayerActionInput,
  PlayersResult,
  QuickAction,
  Role,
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
} from "@rcon/shared";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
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

export interface AuthState {
  setupRequired: boolean;
  user: User | null;
}

export const api = {
  authState: () => request<AuthState>("GET", "/api/auth/state"),
  setup: (username: string, password: string) => request<{ user: User }>("POST", "/api/auth/setup", { username, password }),
  login: (username: string, password: string) => request<{ user: User }>("POST", "/api/auth/login", { username, password }),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),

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

  audit: (limit = 200) => request<AuditEntry[]>("GET", `/api/audit?limit=${limit}`),

  users: () => request<User[]>("GET", "/api/users"),
  createUser: (username: string, password: string, role: Role) => request<User>("POST", "/api/users", { username, password, role }),
  updateUser: (id: number, fields: { role?: Role; password?: string }) => request<User>("PUT", `/api/users/${id}`, fields),
  deleteUser: (id: number) => request<{ ok: true }>("DELETE", `/api/users/${id}`),
};
