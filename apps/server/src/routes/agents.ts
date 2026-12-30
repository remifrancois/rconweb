import crypto from "node:crypto";
import net from "node:net";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { AGENT_GAME_IDS, type AgentGameId, type AgentInfo, type AgentRecord } from "@rcon/shared";
import { AgentClient, AgentError } from "../services/agent-client.js";
import type { AppContext } from "./context.js";

const agentId = z.string().regex(/^[a-z0-9-]{1,32}$/, "Use lowercase letters, digits and dashes");
const instanceId = z.string().regex(/^[a-z0-9-]{1,32}$/);
const agentUrl = z
  .string()
  .url()
  .refine((u) => new URL(u).protocol === "https:", "Agent URLs use https://")
  .transform((u) => new URL(u).origin);
const filePath = z.string().min(1).max(200);

const fingerprintOf = (pem: string) => new crypto.X509Certificate(pem).fingerprint256;

/** RCON password line for server.cfg, replacing an existing one. */
export function setRconPassword(cfg: string, password: string): string {
  const line = `rcon_password "${password}"`;
  return /^\s*rcon_password\b.*$/m.test(cfg) ? cfg.replace(/^\s*rcon_password\b.*$/m, line) : `${cfg.replace(/\s*$/, "")}\n${line}\n`;
}

export function registerAgentRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { audit } = ctx;
  const admin = ctx.guard.can("agents.manage");
  const user = (req: FastifyRequest) => req.user!.username;
  const clients = new Map<string, { url: string; client: AgentClient }>();

  const client = (a: AgentRecord): AgentClient => {
    if (!ctx.pki) throw Object.assign(new Error("Server manager is disabled"), { statusCode: 400 });
    const c = clients.get(a.id);
    if (c && c.url === a.url) return c.client;
    const created = new AgentClient({ url: a.url, agentId: a.id, credentials: ctx.pki.clientCredentials(), timeoutMs: 15_000, fingerprint: ctx.agents.fingerprint(a.id) });
    clients.set(a.id, { url: a.url, client: created });
    return created;
  };
  const disconnect = (id: string) => {
    clients.get(id)?.client.close();
    clients.delete(id);
  };
  const load = (req: FastifyRequest) => {
    const { id } = z.object({ id: agentId }).parse(req.params);
    const a = ctx.agents.get(id);
    if (!a) throw Object.assign(new Error("Agent not found"), { statusCode: 404 });
    return a;
  };
  const call = async <T>(reply: FastifyReply, fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AgentError) return reply.code(e.status >= 400 && e.status < 600 ? e.status : 502).send({ error: `Agent: ${e.message}` });
      throw e;
    }
  };

  app.get("/api/agents", admin, async () => {
    const list = ctx.agents.list();
    return Promise.all(
      list.map(async (a) => {
        try {
          const info: AgentInfo = await Promise.race([
            client(a).info(),
            new Promise<never>((_, rej) => setTimeout(() => rej(new AgentError(504, "timeout")), 4000)),
          ]);
          return { agent: a, info, error: null };
        } catch (e) {
          return { agent: a, info: null, error: (e as Error).message };
        }
      }),
    );
  });

  app.post("/api/agents", admin, async (req, reply) => {
    if (!ctx.pki) return reply.code(400).send({ error: "Server manager is disabled" });
    const body = z.object({ id: agentId, name: z.string().trim().min(1).max(64), url: agentUrl }).parse(req.body);
    if (ctx.agents.get(body.id)) return reply.code(409).send({ error: "An agent with this id already exists" });
    const host = new URL(body.url).hostname.replace(/^\[|\]$/g, "");
    const bundle = await ctx.pki.issueAgentBundle(body.id, body.name, [host]);
    const a = ctx.agents.create(body);
    ctx.agents.setFingerprint(a.id, fingerprintOf(bundle.cert));
    disconnect(a.id);
    audit.add(user(req), null, "agent-create", `${a.id} ${a.url}`);
    // The bundle holds the agent's private key. It is returned once and never stored by the panel.
    return reply.code(201).send({ agent: a, bundle });
  });

  app.post("/api/agents/:id/bundle", admin, async (req) => {
    const a = load(req);
    if (!ctx.pki) throw Object.assign(new Error("Server manager is disabled"), { statusCode: 400 });
    const bundle = await ctx.pki.issueAgentBundle(a.id, a.name, [new URL(a.url).hostname.replace(/^\[|\]$/g, "")]);
    // From now on only the new certificate is accepted.
    ctx.agents.setFingerprint(a.id, fingerprintOf(bundle.cert));
    disconnect(a.id);
    audit.add(user(req), null, "agent-reissue", a.id);
    return { bundle };
  });

  app.put("/api/agents/:id", admin, async (req) => {
    const a = load(req);
    const body = z.object({ name: z.string().trim().min(1).max(64), url: agentUrl }).parse(req.body);
    disconnect(a.id);
    audit.add(user(req), null, "agent-update", `${a.id} ${body.url}`);
    return ctx.agents.update(a.id, body);
  });

  app.delete("/api/agents/:id", admin, async (req) => {
    const a = load(req);
    ctx.agents.delete(a.id);
    disconnect(a.id);
    audit.add(user(req), null, "agent-delete", a.id);
    return { ok: true };
  });

  // ------------------------------------------------------------------ instances

  const instanceInput = z.object({
    name: z.string().trim().min(1).max(64),
    game: z.enum(AGENT_GAME_IDS as [AgentGameId, ...AgentGameId[]]),
    port: z.number().int().min(1024).max(65535),
    map: z.string().regex(/^[A-Za-z0-9_\-.]{1,64}$/),
    maxPlayers: z.number().int().min(1).max(64),
    extraArgs: z.string().max(500).default(""),
    autoRestart: z.boolean().default(true),
    gslt: z.string().max(64).optional(),
  });
  const ip = (req: FastifyRequest) => z.object({ id: agentId, iid: instanceId }).parse(req.params);

  app.get("/api/agents/:id/instances", admin, async (req, reply) => call(reply, () => client(load(req)).instances()));

  app.put("/api/agents/:id/instances/:iid", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const body = instanceInput.parse(req.body);
    audit.add(user(req), null, "agent-instance-save", `${a.id}/${iid} ${body.game}:${body.port}`);
    return call(reply, () => client(a).putInstance({ ...body, id: iid }));
  });

  app.delete("/api/agents/:id/instances/:iid", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const { files } = z.object({ files: z.enum(["true", "false"]).default("false") }).parse(req.query);
    audit.add(user(req), null, "agent-instance-delete", `${a.id}/${iid}${files === "true" ? " (files)" : ""}`);
    return call(reply, async () => {
      await client(a).deleteInstance(iid, files === "true");
      return { ok: true };
    });
  });

  app.post("/api/agents/:id/instances/:iid/:action", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const { action } = z.object({ action: z.enum(["install", "update", "validate", "start", "stop", "restart"]) }).parse(req.params);
    audit.add(user(req), null, `agent-${action}`, `${a.id}/${iid}`);
    return call(reply, async (): Promise<unknown> => {
      const c = client(a);
      switch (action) {
        case "install":
          return c.install(iid);
        case "update":
          return c.update(iid);
        case "validate":
          return c.validate(iid);
        case "start":
          return c.start(iid);
        case "stop":
          return c.stop(iid);
        case "restart":
          return c.restart(iid);
      }
    });
  });

  app.get("/api/agents/:id/instances/:iid/console", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const { lines } = z.object({ lines: z.coerce.number().int().min(1).max(2000).default(300) }).parse(req.query);
    return call(reply, async () => ({ lines: await client(a).console(iid, lines) }));
  });

  app.get("/api/agents/:id/instances/:iid/files", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const { dir } = z.object({ dir: filePath.default("cfg") }).parse(req.query);
    return call(reply, () => client(a).listFiles(iid, dir));
  });

  app.get("/api/agents/:id/instances/:iid/file", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const { path } = z.object({ path: filePath }).parse(req.query);
    return call(reply, async () => ({ path, content: await client(a).readFile(iid, path) }));
  });

  app.put("/api/agents/:id/instances/:iid/file", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const body = z.object({ path: filePath, content: z.string().max(1024 * 1024) }).parse(req.body);
    audit.add(user(req), null, "agent-file-write", `${a.id}/${iid} ${body.path}`);
    return call(reply, async () => {
      await client(a).writeFile(iid, body.path, body.content);
      return { ok: true };
    });
  });

  app.get("/api/agents/:id/jobs", admin, async (req, reply) => call(reply, () => client(load(req)).jobs()));
  app.get("/api/agents/:id/jobs/:jid", admin, async (req, reply) => {
    const a = load(req);
    const { jid } = z.object({ jid: z.string().regex(/^[A-Za-z0-9\-]{1,64}$/) }).parse(req.params);
    return call(reply, () => client(a).job(jid));
  });
  app.post("/api/agents/:id/steamcmd", admin, async (req, reply) => {
    const a = load(req);
    audit.add(user(req), null, "agent-steamcmd-install", a.id);
    return call(reply, () => client(a).installSteamcmd());
  });

  /**
   * Adds an agent-managed server to the panel: writes a fresh random rcon_password into its
   * server.cfg (applied on the next start/restart) and creates the RCON server entry.
   */
  app.post("/api/agents/:id/instances/:iid/link", admin, async (req, reply) => {
    const a = load(req);
    const { iid } = ip(req);
    const body = z.object({ group: z.string().trim().max(60).default("") }).parse(req.body ?? {});
    return call(reply, async () => {
      const c = client(a);
      const inst = (await c.instances()).find((x) => x.id === iid);
      if (!inst) return reply.code(404).send({ error: "Instance not found" });
      if (!inst.status.installed) return reply.code(409).send({ error: "Install the server first (SteamCMD)" });
      const password = crypto.randomBytes(18).toString("base64url");
      let cfg = "";
      try {
        cfg = await c.readFile(iid, "cfg/server.cfg");
      } catch (e) {
        if (!(e instanceof AgentError) || e.status !== 404) throw e;
      }
      await c.writeFile(iid, "cfg/server.cfg", setRconPassword(cfg, password));
      const host = new URL(a.url).hostname.replace(/^\[|\]$/g, "");
      const s = ctx.servers.create({
        name: inst.name,
        game: inst.game,
        host: net.isIP(host) || /^[A-Za-z0-9.\-]+$/.test(host) ? host : "127.0.0.1",
        port: inst.port,
        rconPassword: password,
        adminPlugin: "none",
        group: body.group,
        notes: `Managed by agent ${a.id} (instance ${iid})`,
      });
      audit.add(user(req), s.id, "agent-link", `${a.id}/${iid}`);
      ctx.serversChanged(s);
      return reply.code(201).send({ server: s, restartNeeded: inst.status.running });
    });
  });
}
