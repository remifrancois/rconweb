/**
 * What a role may do. The three built-in roles are fixed; custom roles pick from this list on the Roles page.
 * Looking at servers, events and results needs no permission: every signed-in user can.
 * Users and roles are managed by administrators only, so nobody can raise their own rights.
 */
export const PERMISSIONS = [
  "servers.manage", "servers.control", "console.use", "console.full",
  "players.moderate", "chat.send",
  "matches.run", "tournaments.run", "tournaments.manage",
  "lan.run", "lan.manage",
  "presets.manage", "schedules.manage", "rank.manage",
  "agents.manage", "settings.manage", "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** How the Roles page groups them. */
export const PERMISSION_GROUPS: { id: "servers" | "players" | "competition" | "lan" | "automation" | "panel"; permissions: Permission[] }[] = [
  { id: "servers", permissions: ["servers.control", "console.use", "console.full", "servers.manage"] },
  { id: "players", permissions: ["players.moderate", "chat.send"] },
  { id: "competition", permissions: ["matches.run", "tournaments.run", "tournaments.manage", "rank.manage"] },
  { id: "lan", permissions: ["lan.run", "lan.manage"] },
  { id: "automation", permissions: ["presets.manage", "schedules.manage"] },
  { id: "panel", permissions: ["agents.manage", "settings.manage", "audit.view"] },
];

/** A permission that makes no sense without another one. */
export const PERMISSION_NEEDS: Partial<Record<Permission, Permission>> = {
  "console.full": "console.use",
  "tournaments.manage": "tournaments.run",
  "lan.manage": "lan.run",
};

/** Permissions that can lead to full control of a game server or a machine: only for people you trust like an administrator. */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = ["console.full", "servers.manage", "agents.manage", "settings.manage"];

/** Removes duplicates, adds what is needed, and sorts in list order. */
export function normalizePermissions(list: readonly Permission[]): Permission[] {
  const set = new Set(list);
  for (const p of list) {
    const needed = PERMISSION_NEEDS[p];
    if (needed) set.add(needed);
  }
  return PERMISSIONS.filter((p) => set.has(p));
}

export type BuiltinRole = "admin" | "operator" | "viewer";

export const BUILTIN_ROLES: Record<BuiltinRole, readonly Permission[]> = {
  admin: PERMISSIONS,
  operator: ["servers.control", "console.use", "players.moderate", "chat.send", "matches.run", "tournaments.run", "lan.run"],
  viewer: [],
};

export const isBuiltinRole = (id: string): id is BuiltinRole => Object.hasOwn(BUILTIN_ROLES, id);

export interface RoleInput {
  name: string;
  description: string;
  permissions: Permission[];
}

export interface RoleInfo extends RoleInput {
  /** "admin", "operator", "viewer", or the id of a custom role. */
  id: string;
  builtin: boolean;
  /** Accounts that have this role. */
  users: number;
}

type HasPermissions = { permissions: readonly Permission[] } | null | undefined;

/** True when the user has at least one of the permissions. */
export const hasPermission = (user: HasPermissions, ...anyOf: Permission[]): boolean => !!user && anyOf.some((p) => user.permissions.includes(p));

/** People running the games: they see join passwords. */
export const runsGames = (user: HasPermissions): boolean =>
  hasPermission(user, "servers.control", "console.use", "matches.run", "tournaments.run", "lan.run");
