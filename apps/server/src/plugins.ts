import type { FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import session from "@fastify/session";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { z } from "zod";
import type { User } from "@rcon/shared";
import type { AppOptions } from "./options.js";
import type { SqliteSessionStore } from "./lib/session-store.js";
import type { UserRepo } from "./services/repos.js";
import { TemplateError } from "./services/templates.js";

declare module "fastify" {
  interface Session {
    userId?: number;
  }
  interface FastifyRequest {
    user: User | null;
  }
}

export const SESSION_TTL_MS = 7 * 24 * 3600_000;

/** Error handler, Host/Origin checks, security headers, rate limiting, sessions, WebSocket and the request user. */
export async function registerPlugins(app: FastifyInstance, opts: AppOptions, store: SqliteSessionStore, users: UserRepo): Promise<void> {
  const allowedOrigins = new Set<string>(opts.extraOrigins);
  for (const h of opts.allowedHosts) allowedOrigins.add(`http://${h}:${opts.port}`);
  const allowedHostHeaders = new Set(opts.allowedHosts.flatMap((h) => [h, `${h}:${opts.port}`]));

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    }
    if (err instanceof TemplateError) return reply.code(400).send({ error: err.message });
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? "Internal error" : err.message });
  });

  // DNS rebinding: a malicious site resolving to 127.0.0.1 would send its own Host header.
  app.addHook("onRequest", async (req, reply) => {
    const host = (req.headers.host ?? "").toLowerCase();
    if (!allowedHostHeaders.has(host)) {
      return reply.code(421).send({ error: "Unknown host" });
    }
    // CSRF: browsers always send Origin on cross-site state-changing requests and on WebSocket upgrades.
    const origin = req.headers.origin;
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.upgrade === "websocket";
    if (unsafe && origin !== undefined && !allowedOrigins.has(origin)) {
      return reply.code(403).send({ error: "Cross-origin request blocked" });
    }
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'"],
        // Steam avatars come from Valve's CDN.
        imgSrc: ["'self'", "data:", "https://avatars.steamstatic.com", "https://avatars.akamai.steamstatic.com", "https://avatars.cloudflare.steamstatic.com"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    // Plain http on loopback: HSTS would break the panel.
    hsts: false,
  });
  await app.register(rateLimit, { global: false });
  await app.register(cookie);
  await app.register(session, {
    secret: opts.sessionSecret,
    cookieName: "rcon_sid",
    store,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: "strict", secure: "auto", maxAge: SESSION_TTL_MS, path: "/" },
  });
  await app.register(websocket);

  app.decorateRequest("user", null);
  app.addHook("preHandler", async (req) => {
    const uid = req.session?.userId;
    req.user = uid ? users.get(uid) : null;
  });
}
