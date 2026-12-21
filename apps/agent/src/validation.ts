import { z } from "zod";
import type { AgentInstanceConfig } from "@rcon/shared";
import { badRequest } from "./errors.js";

export const ID_RE = /^[a-z0-9-]{1,32}$/;
export const MAP_RE = /^[A-Za-z0-9_\-.]{1,64}$/;
/** One extra launch argument token. No shell metacharacters (`;`, `&`, `|`, `$`, backticks, parentheses, quotes other than `"`, redirections...). */
export const ARG_TOKEN_RE = /^[A-Za-z0-9_\-+.:=/,"]+$/;
const GSLT_RE = /^[A-Za-z0-9]{1,64}$/;
const hasControlChars = (s: string) => [...s].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);

export function assertId(id: unknown, what = "instance id"): string {
  if (typeof id !== "string" || !ID_RE.test(id)) throw badRequest(`invalid ${what}`);
  return id;
}

/** Splits extraArgs on whitespace and validates every token. Throws on any invalid token. */
export function splitExtraArgs(extraArgs: string): string[] {
  const tokens = extraArgs.split(/\s+/).filter((t) => t.length > 0);
  for (const t of tokens) {
    if (!ARG_TOKEN_RE.test(t)) throw badRequest(`extraArgs: invalid token ${JSON.stringify(t.slice(0, 40))}`);
  }
  return tokens;
}

export const isValidExtraArgs = (extraArgs: string): boolean => {
  try {
    splitExtraArgs(extraArgs);
    return true;
  } catch {
    return false;
  }
};

export const instanceConfigSchema = z.strictObject({
  id: z.string().regex(ID_RE, "id must match [a-z0-9-]{1,32}"),
  name: z
    .string()
    .min(1)
    .max(64)
    .refine((s) => !hasControlChars(s), "name must not contain control characters"),
  game: z.enum(["cs16", "css", "cs2"]),
  port: z.number().int().min(1024).max(65535),
  map: z.string().regex(MAP_RE, "map must match [A-Za-z0-9_-.]{1,64}"),
  maxPlayers: z.number().int().min(1).max(64),
  extraArgs: z.string().max(1024).refine(isValidExtraArgs, "extraArgs contains a forbidden character (allowed: A-Z a-z 0-9 _ - + . : = / , \")"),
  autoRestart: z.boolean(),
  /** "***" keeps the stored token, "" clears it. */
  gslt: z
    .string()
    .refine((s) => s === "" || s === "***" || GSLT_RE.test(s), "gslt must be alphanumeric")
    .optional(),
});

export type InstanceConfigInput = z.infer<typeof instanceConfigSchema>;

/** Stored form (gslt is the real token or absent). */
export const storedInstanceSchema = instanceConfigSchema.extend({
  gslt: z.string().regex(GSLT_RE).optional(),
});

// Compile-time check that the stored schema matches the contract type.
const _contractCheck = (c: z.infer<typeof storedInstanceSchema>): AgentInstanceConfig => c;
void _contractCheck;

export function zodMessage(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
}
