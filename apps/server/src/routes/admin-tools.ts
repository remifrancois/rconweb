import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { cvarsFor, parseCvarValues, parsePluginList, validateCvarValue, type Role, type ServerConfig } from "@rcon/shared";
import type { ServerHub } from "../services/hub.js";
import type { AuditRepo } from "../services/repos.js";
import { sanitizeText } from "../services/templates.js";

type Guard = { preHandler: (req: FastifyRequest, reply: FastifyReply) => Promise<void> };

export interface AdminToolsContext {
  hub: ServerHub;
  audit: AuditRepo;
  loadServer: (req: FastifyRequest) => ServerConfig;
  pushConsole: (username: string, server: ServerConfig, command: string, output: string, ok: boolean) => void;
  guard: Record<Role, Guard>;
}

const fileToken = z
  .string()
  .regex(/^[A-Za-z0-9_\-./]{1,96}$/, "Invalid file name")
  .refine((s) => !s.includes(".."), "Invalid file name");
const indexToken = z.coerce.number().int().min(1).max(999);
const AMX_COLORS = ["white", "red", "green", "blue", "yellow", "magenta", "cyan"] as const;

/** Commands allowed from the Metamod and AMX Mod X tabs. Everything else goes through the console. */
export function pluginCommand(
  kind: "meta" | "amxx",
  action: string,
  target: string | undefined,
  message?: { text: string; color: (typeof AMX_COLORS)[number]; position: "center" | "top" },
): { command: string; adminOnly: boolean } {
  const idx = () => String(indexToken.parse(target));
  const file = () => fileToken.parse(target);
  if (kind === "meta") {
    switch (action) {
      case "list":
        return { command: "meta list", adminOnly: false };
      case "version":
        return { command: "meta version", adminOnly: false };
      case "refresh":
        return { command: "meta refresh", adminOnly: false };
      case "pause":
        return { command: `meta pause ${idx()}`, adminOnly: false };
      case "unpause":
        return { command: `meta unpause ${idx()}`, adminOnly: false };
      case "unload":
        return { command: `meta unload ${idx()}`, adminOnly: true };
      case "load":
        return { command: `meta load ${file()}`, adminOnly: true };
    }
  } else {
    switch (action) {
      case "list":
        return { command: "amxx plugins", adminOnly: false };
      case "modules":
        return { command: "amxx modules", adminOnly: false };
      case "version":
        return { command: "amxx version", adminOnly: false };
      case "cvars":
        return { command: "amxx cvars", adminOnly: false };
      case "pause":
        return { command: `amxx pause ${file()}`, adminOnly: false };
      case "unpause":
        return { command: `amxx unpause ${file()}`, adminOnly: false };
      case "reloadadmins":
        return { command: "amx_reloadadmins", adminOnly: false };
      case "say": {
        if (!message) throw Object.assign(new Error("Message required"), { statusCode: 400 });
        const text = sanitizeText(message.text, 150);
        if (!text) throw Object.assign(new Error("Message required"), { statusCode: 400 });
        return { command: `${message.position === "top" ? "amx_tsay" : "amx_csay"} ${message.color} "${text}"`, adminOnly: false };
      }
    }
  }
  throw Object.assign(new Error("Unknown action"), { statusCode: 400 });
}

export function registerAdminToolRoutes(app: FastifyInstance, ctx: AdminToolsContext): void {
  const { guard, audit, hub } = ctx;

  // ------------------------------------------------------------------ quick settings (cvars)

  app.get("/api/servers/:id/cvars", guard.operator, async (req, reply) => {
    const s = ctx.loadServer(req);
    const names = cvarsFor(s.game).map((c) => c.name);
    const res = await hub.execScript(s, names);
    if (!res.every((r) => r.ok)) return reply.code(502).send({ error: res.find((r) => !r.ok)?.error ?? "RCON failed" });
    const parsed = parseCvarValues(res.map((r) => r.output).join("\n"));
    return { values: Object.fromEntries(names.filter((n) => n in parsed).map((n) => [n, parsed[n]!])) };
  });

  app.post("/api/servers/:id/cvar", guard.operator, async (req, reply) => {
    const s = ctx.loadServer(req);
    const body = z.object({ name: z.string().max(64), value: z.union([z.number(), z.string().max(32), z.boolean()]) }).parse(req.body);
    const cvar = cvarsFor(s.game).find((c) => c.name === body.name);
    if (!cvar) return reply.code(400).send({ error: "Not a quick setting for this game" });
    let value: string;
    try {
      value = validateCvarValue(cvar, body.value);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    const command = `${cvar.name} ${value}`;
    audit.add(req.user!.username, s.id, "cvar", command);
    const r = await hub.exec(s, command);
    ctx.pushConsole(req.user!.username, s, command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: r.ok, name: cvar.name, value, error: r.error };
  });

  // ------------------------------------------------------------------ Metamod / AMX Mod X

  const kindParam = z.object({ kind: z.enum(["meta", "amxx"]) });
  const allowed = (s: ServerConfig, kind: "meta" | "amxx") => (kind === "meta" ? s.adminPlugin !== "none" : s.adminPlugin === "amxmodx" && s.game === "cs16");

  app.get("/api/servers/:id/plugins/:kind", guard.operator, async (req, reply) => {
    const s = ctx.loadServer(req);
    const { kind } = kindParam.parse(req.params);
    if (!allowed(s, kind)) return reply.code(400).send({ error: kind === "meta" ? "This server has no Metamod-based admin plugin set" : "AMX Mod X is only for CS 1.6 servers with the AMX Mod X plugin set" });
    const r = await hub.exec(s, kind === "meta" ? "meta list" : "amxx plugins");
    if (!r.ok) return reply.code(502).send({ error: r.error });
    return { raw: r.output, rows: parsePluginList(r.output, kind) };
  });

  app.post("/api/servers/:id/plugins/:kind", guard.operator, async (req, reply) => {
    const s = ctx.loadServer(req);
    const { kind } = kindParam.parse(req.params);
    if (!allowed(s, kind)) return reply.code(400).send({ error: "Not available on this server" });
    const body = z
      .object({
        action: z.string().max(20),
        target: z.string().max(96).optional(),
        message: z.object({ text: z.string().max(200), color: z.enum(AMX_COLORS), position: z.enum(["center", "top"]) }).optional(),
      })
      .parse(req.body);
    const { command, adminOnly } = pluginCommand(kind, body.action, body.target, body.message);
    if (adminOnly && req.user!.role !== "admin") return reply.code(403).send({ error: "Only admins can load or unload plugins" });
    audit.add(req.user!.username, s.id, `${kind}:${body.action}`, command);
    const r = await hub.exec(s, command);
    ctx.pushConsole(req.user!.username, s, command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: r.ok, command, output: r.output, error: r.error };
  });
}
