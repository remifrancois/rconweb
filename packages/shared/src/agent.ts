import type { GameId } from "./types.js";

/** Games the server manager can install and run through SteamCMD (Counter-Strike only). */
export type AgentGameId = Extract<GameId, "cs16" | "css" | "cs2">;

/**
 * Server manager agent API (HTTPS + mutual TLS). The agent runs on a game host and manages
 * dedicated server installs (SteamCMD) and processes. The panel is its only client.
 */

export interface AgentInstanceConfig {
  /** Slug, unique on the agent: [a-z0-9-]{1,32}. Also the install folder name under the agent's instances root. */
  id: string;
  name: string;
  game: AgentGameId;
  port: number;
  map: string;
  maxPlayers: number;
  /** Extra launch arguments, split on whitespace (no shell). */
  extraArgs: string;
  autoRestart: boolean;
  /** Steam Game Server Login Token (needed for public CS2/CSS servers). Write-only: the API returns "***" when set. */
  gslt?: string;
}

export interface AgentInstanceStatus {
  running: boolean;
  pid: number | null;
  startedAt: string | null;
  restarts: number;
  installed: boolean;
  lastExit: { code: number | null; signal: string | null; at: string } | null;
}

export type AgentInstance = AgentInstanceConfig & { status: AgentInstanceStatus };

export interface AgentInfo {
  agentId: string;
  version: string;
  hostname: string;
  platform: string;
  arch: string;
  /** Path of the SteamCMD binary, or null when not installed. */
  steamcmd: string | null;
  uptimeSec: number;
  instances: AgentInstance[];
}

export interface AgentJob {
  id: string;
  kind: "install" | "update" | "validate" | "steamcmd";
  instanceId: string | null;
  status: "running" | "done" | "failed";
  startedAt: string;
  endedAt: string | null;
  /** Last lines of output. */
  log: string[];
}

/** Enrollment bundle the panel generates and the agent loads (contains the agent's private key). */
export interface AgentBundle {
  version: 1;
  agentId: string;
  name: string;
  /** PEM. */
  caCert: string;
  cert: string;
  key: string;
}

/** Common name of the panel's client certificate. */
export const AGENT_PANEL_CN = "rcon-panel";
export const agentCn = (agentId: string) => `rcon-agent:${agentId}`;

/** Steam app ids for SteamCMD. CS 1.6 also needs `+app_set_config 90 mod cstrike`. */
export const STEAM_APP_IDS: Record<AgentGameId, number> = { cs16: 90, css: 232330, cs2: 730 };
