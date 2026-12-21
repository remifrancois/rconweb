import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { z } from "zod";

export const configSchema = z.strictObject({
  bundle: z.string().min(1).default("./bundle.json"),
  listenHost: z.string().min(1).default("127.0.0.1"),
  port: z.number().int().min(1).max(65535).default(8744),
  dataDir: z.string().min(1).default("./agent-data"),
  instancesRoot: z.string().min(1).default("./servers"),
  steamcmdPath: z.string().min(1).nullable().default(null),
});

export interface AgentConfig {
  /** Absolute paths (relative ones in the file are resolved against the config file's folder). */
  bundle: string;
  listenHost: string;
  port: number;
  dataDir: string;
  instancesRoot: string;
  steamcmdPath: string | null;
  /** Whether the config file existed (defaults are used otherwise). */
  fromFile: boolean;
}

export function loadConfig(file: string): AgentConfig {
  const abs = path.resolve(file);
  const exists = fs.existsSync(abs);
  let raw: unknown = {};
  if (exists) {
    try {
      raw = JSON.parse(fs.readFileSync(abs, "utf8"));
    } catch {
      throw new Error(`${abs} is not valid JSON`);
    }
  }
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`${abs}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const c = parsed.data;
  const base = path.dirname(abs);
  return {
    bundle: path.resolve(base, c.bundle),
    listenHost: c.listenHost,
    port: c.port,
    dataDir: path.resolve(base, c.dataDir),
    instancesRoot: path.resolve(base, c.instancesRoot),
    steamcmdPath: c.steamcmdPath ? path.resolve(base, c.steamcmdPath) : null,
    fromFile: exists,
  };
}

export function isLoopback(host: string): boolean {
  if (host === "localhost") return true;
  if (net.isIPv4(host)) return host.startsWith("127.");
  return host === "::1";
}
