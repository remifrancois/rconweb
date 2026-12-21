import tls from "node:tls";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { AGENT_PANEL_CN, type AgentBundle } from "@rcon/shared";
import { HttpError } from "./errors.js";
import { AgentManager, type ManagerOptions } from "./manager.js";
import { MAX_FILE_BYTES } from "./paths.js";
import { CONSOLE_LINES } from "./supervisor.js";
import { assertId } from "./validation.js";

export { AgentManager, type ManagerOptions } from "./manager.js";
export { parseBundle, loadBundle } from "./bundle.js";

export const DEFAULT_PORT = 8744;
export const DEFAULT_LISTEN_HOST = "127.0.0.1";

export interface AgentServerOptions extends ManagerOptions {
  bundle: AgentBundle;
  /** Defaults to 127.0.0.1. On a LAN, use the host's LAN IP; never expose the port to the internet. */
  listenHost?: string;
  /** Defaults to 8744; 0 picks a free port. */
  port?: number;
  logger?: boolean;
}

export interface AgentServer {
  manager: AgentManager;
  listen(): Promise<{ port: number; host: string }>;
  /** Stops game servers and SteamCMD jobs, then closes the HTTPS listener. */
  close(): Promise<void>;
}

/** The peer certificate must chain to the panel CA (checked by TLS) and carry the panel CN. */
function isPanel(req: FastifyRequest): boolean {
  const sock = req.raw.socket;
  if (!(sock instanceof tls.TLSSocket) || !sock.authorized) return false;
  const cert = sock.getPeerCertificate();
  const cn: unknown = cert?.subject?.CN;
  return typeof cn === "string" && cn === AGENT_PANEL_CN;
}

type IdParams = { Params: { id: string } };

export function createAgentServer(options: AgentServerOptions): AgentServer {
  const { bundle } = options;
  const manager = new AgentManager(options);
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 4 * MAX_FILE_BYTES,
    https: {
      ca: bundle.caCert,
      cert: bundle.cert,
      key: bundle.key,
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    },
  });

  app.addHook("onRequest", async (req, reply) => {
    if (!isPanel(req)) return reply.code(403).send({ error: "client certificate is not the panel's" });
  });

  app.setErrorHandler((err: unknown, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
    const status = typeof err === "object" && err !== null && "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error(err);
      return reply.code(500).send({ error: "internal error" });
    }
    const message = err instanceof Error ? err.message : "bad request";
    return reply.code(status).send({ error: message });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not found" }));

  app.get("/v1/info", async () => manager.info(bundle.agentId));
  app.get("/v1/instances", async () => manager.listInstances());
  app.get<IdParams>("/v1/instances/:id", async (req) => manager.getInstance(assertId(req.params.id)));
  app.put<IdParams & { Body: unknown }>("/v1/instances/:id", async (req) => manager.putInstance(assertId(req.params.id), req.body));
  app.delete<IdParams & { Querystring: { files?: string } }>("/v1/instances/:id", async (req) => {
    const files = req.query.files;
    if (files !== undefined && files !== "true" && files !== "false") throw new HttpError(400, "files must be true or false");
    await manager.deleteInstance(assertId(req.params.id), files === "true");
    return { ok: true };
  });

  for (const kind of ["install", "update", "validate"] as const) {
    app.post<IdParams>(`/v1/instances/:id/${kind}`, async (req, reply) => reply.code(202).send(manager.runSteamcmdJob(assertId(req.params.id), kind)));
  }
  app.post<IdParams>("/v1/instances/:id/start", async (req) => manager.start(assertId(req.params.id)));
  app.post<IdParams>("/v1/instances/:id/stop", async (req) => manager.stop(assertId(req.params.id)));
  app.post<IdParams>("/v1/instances/:id/restart", async (req) => manager.restart(assertId(req.params.id)));

  app.get<IdParams & { Querystring: { lines?: string } }>("/v1/instances/:id/console", async (req) => {
    const raw = req.query.lines ?? "200";
    const lines = Number(raw);
    if (!/^\d{1,5}$/.test(raw) || lines < 1 || lines > CONSOLE_LINES) throw new HttpError(400, `lines must be 1-${CONSOLE_LINES}`);
    return { lines: manager.console(assertId(req.params.id), lines) };
  });

  app.get<IdParams & { Querystring: { dir?: string } }>("/v1/instances/:id/files", async (req) => manager.listFiles(assertId(req.params.id), req.query.dir ?? ""));
  app.get<IdParams & { Querystring: { path?: string } }>("/v1/instances/:id/file", async (req) => manager.readFile(assertId(req.params.id), req.query.path));
  app.put<IdParams & { Querystring: { path?: string }; Body: unknown }>("/v1/instances/:id/file", async (req) => {
    const body = req.body;
    const content = typeof body === "object" && body !== null && "content" in body ? body.content : undefined;
    return manager.writeFile(assertId(req.params.id), req.query.path, content);
  });

  app.get("/v1/jobs", async () => manager.listJobs());
  app.get<{ Params: { id: string } }>("/v1/jobs/:id", async (req) => manager.getJob(req.params.id));
  app.post("/v1/steamcmd/install", async (_req, reply) => reply.code(202).send(manager.installSteamcmd()));

  let closing: Promise<void> | null = null;
  return {
    manager,
    async listen() {
      const host = options.listenHost ?? DEFAULT_LISTEN_HOST;
      await app.listen({ host, port: options.port ?? DEFAULT_PORT });
      const addr = app.server.address() as AddressInfo;
      return { port: addr.port, host: addr.address };
    },
    close() {
      closing ??= (async () => {
        await manager.shutdown();
        await app.close();
      })();
      return closing;
    },
  };
}
