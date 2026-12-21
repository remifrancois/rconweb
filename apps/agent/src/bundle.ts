import fs from "node:fs";
import { z } from "zod";
import type { AgentBundle } from "@rcon/shared";
import { ID_RE } from "./validation.js";

const pem = (label: RegExp) => z.string().max(20_000).regex(label);

export const bundleSchema = z.object({
  version: z.literal(1),
  agentId: z.string().regex(ID_RE),
  name: z.string().min(1).max(128),
  caCert: pem(/-----BEGIN CERTIFICATE-----/),
  cert: pem(/-----BEGIN CERTIFICATE-----/),
  key: pem(/-----BEGIN (EC |)PRIVATE KEY-----/),
});

export function parseBundle(raw: string, source: string): AgentBundle {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`${source} is not valid JSON`);
  }
  const parsed = bundleSchema.safeParse(json);
  if (!parsed.success) throw new Error(`${source} is not a valid agent bundle`);
  return parsed.data;
}

export function loadBundle(file: string): AgentBundle {
  if (!fs.existsSync(file)) throw new Error(`bundle not found: ${file} (run "enroll <bundle.json>" first)`);
  return parseBundle(fs.readFileSync(file, "utf8"), file);
}
