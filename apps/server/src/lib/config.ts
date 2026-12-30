import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Walks up from this file to the folder holding pnpm-workspace.yaml (works from src/ and dist/). */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

const repoRoot = findRepoRoot();

function int(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
}

function httpUrl(name: string): URL | null {
  const raw = process.env[name];
  if (!raw) return null;
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} must start with http:// or https://`);
  return url;
}

export const config = {
  // Loopback by default: the panel holds RCON passwords for every server.
  host: process.env.HOST || "127.0.0.1",
  port: int("PORT", 8742, 1, 65535),
  dataDir: path.resolve(repoRoot, process.env.DATA_DIR || "data"),
  secretKeyHex: process.env.RCON_SECRET_KEY || null,
  pollIntervalSec: int("POLL_INTERVAL", 10, 2, 3600),
  webDist: path.resolve(repoRoot, "apps/web/dist"),
  /** Game log receiver (UDP for CS 1.6/CSS, HTTP for CS2). LOG_PORT=0 disables it. */
  logHost: process.env.LOG_HOST || "127.0.0.1",
  logPort: int("LOG_PORT", 8743, 0, 65535),
  /** Address the game servers send logs to. Defaults to LOG_HOST. */
  logPublicAddress: process.env.LOG_PUBLIC_ADDRESS || process.env.LOG_HOST || "127.0.0.1",
  steamApiKey: process.env.STEAM_API_KEY || null,
  /** Bearer token for GET /metrics (Prometheus). Unset = disabled. */
  metricsToken: process.env.METRICS_TOKEN || null,
  /** Extra Host header names the panel answers to, comma separated (e.g. a Docker service name). */
  extraHosts: (process.env.ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
  geoipDb: process.env.GEOIP_DB ? path.resolve(repoRoot, process.env.GEOIP_DB) : null,
  /** Address the panel is opened at when it differs from HOST:PORT (reverse proxy, HTTPS, remapped port). */
  panelUrl: httpUrl("PANEL_URL"),
  /** Proxies whose X-Forwarded-* headers are believed when PANEL_URL is set. In a container the proxy's traffic arrives from the Docker network. */
  trustedProxies: process.env.TRUSTED_PROXIES || (process.env.RCON_IN_CONTAINER ? "loopback, uniquelocal" : "loopback"),
  /** Days of chat, audit log and finished matches to keep. 0 = keep everything. */
  retentionDays: int("RETENTION_DAYS", 0, 0, 36500),
  /** The Vite dev server, only when running from sources (pnpm dev), never from a build. */
  devOrigins: fileURLToPath(import.meta.url).endsWith(".ts") ? ["http://127.0.0.1:5173", "http://localhost:5173"] : [],
};
