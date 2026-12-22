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
  /**
   * LOCAL DEV ONLY (env DEMO_BYPASS=1, loopback host only): skips the first-admin setup. Creates an
   * admin "demo" with a random password if the panel has no user yet, and enables the password-less
   * "Enter demo mode" button for that account.
   */
  demoBypass?: boolean;
}
