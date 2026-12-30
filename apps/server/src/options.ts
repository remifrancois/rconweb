import type { DB } from "./lib/db.js";
import type { SecretBox } from "./lib/crypto.js";

export interface AppOptions {
  db: DB;
  box: SecretBox;
  sessionSecret: string;
  port: number;
  pollIntervalSec: number;
  /** Hostnames the panel answers to. Anything else is rejected (DNS rebinding protection). */
  allowedHosts: string[];
  extraOrigins: string[];
  /** Public address of the panel behind a reverse proxy or a remapped port. */
  panelUrl?: URL | null;
  /** Proxies whose X-Forwarded-* headers are believed (addresses, CIDRs, or names such as "loopback"). Only used with panelUrl. */
  trustedProxies?: string;
  /** One-time code required to create the first admin. Set when strangers may reach a fresh panel. */
  setupCode?: string | null;
  /** Days of history to keep; 0 or unset keeps everything. */
  retentionDays?: number;
  /** How often open live feeds are checked against their session (tests shorten it). */
  feedCheckMs?: number;
  webDist?: string;
  /** Starts the status poller, scheduler and log keeper. Off in tests. */
  startPoller?: boolean;
  logger?: boolean;
  /** Game log receiver. Omit to disable. */
  logReceiver?: { host: string; port: number; publicAddress: string };
  steamApiKey?: string | null;
  geoipPath?: string | null;
  /** Bearer token for GET /metrics. Unset = endpoint disabled. */
  metricsToken?: string | null;
  /** Data dir for the agent PKI. Unset = server manager disabled. */
  dataDir?: string;
  /** Delay before the next map of a series auto-launches. */
  nextMapDelayMs?: number;
  /**
   * DEMO ONLY (set by scripts/demo, never by the real entrypoint): usernames anyone can sign in as
   * without a password via POST /api/auth/demo. When unset the route does not exist.
   */
  demoAccounts?: string[];
}
