import net from "node:net";
import type { FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import session from "@fastify/session";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { z } from "zod";
import { runsGames, type User } from "@rcon/shared";
import type { AppOptions } from "./options.js";
import type { SqliteSessionStore } from "./lib/session-store.js";
import type { UserRepo } from "./services/repos.js";
import { redactPasswords } from "./lib/redact.js";
import { TemplateError } from "./services/templates.js";

declare module "fastify" {
  interface Session {
    userId?: number;
    /** When the password was typed. Activity extends a session, but not past MAX_SESSION_MS. */
    signedInAt?: number;
  }
  interface FastifyRequest {
    user: User | null;
  }
}

export const SESSION_TTL_MS = 7 * 24 * 3600_000;
/** Even a session in daily use ends after this long. */
export const MAX_SESSION_MS = 30 * 24 * 3600_000;

/** Rate-limit key: one IPv6 customer owns a whole /64, so it counts as one address. */
export function rateLimitKey(ip: string): string {
  if (!net.isIPv6(ip) || ip.startsWith("::ffff:")) return ip;
  const [head = "", tail] = ip.split("::");
  const left = head.split(":").filter(Boolean);
  const right = (tail ?? "").split(":").filter(Boolean);
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "").toLowerCase()).join(":")}::/64`;
}

/** Error handler, Host/Origin checks, security headers, rate limiting, sessions, WebSocket and the request user. */
export async function registerPlugins(app: FastifyInstance, opts: AppOptions, store: SqliteSessionStore, users: UserRepo): Promise<void> {
  const allowedOrigins = new Set<string>(opts.extraOrigins);
  for (const h of opts.allowedHosts) allowedOrigins.add(`http://${h}:${opts.port}`);
  const allowedHostHeaders = new Set(opts.allowedHosts.flatMap((h) => [h, `${h}:${opts.port}`]));

  if (opts.panelUrl) {
    allowedOrigins.add(opts.panelUrl.origin);
    allowedHostHeaders.add(opts.panelUrl.host.toLowerCase());
  }
  const https = opts.panelUrl?.protocol === "https:";

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown; expose?: boolean }, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    }
    if (err instanceof TemplateError) return reply.code(400).send({ error: err.message });
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500 && !err.expose) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 && !err.expose ? "Internal error" : err.message });
  });

  // DNS rebinding: a malicious site resolving to 127.0.0.1 would send its own Host header.
  app.addHook("onRequest", async (req, reply) => {
    const host = (req.headers.host ?? "").toLowerCase();
    if (!allowedHostHeaders.has(host)) {
      return reply.code(421).send({ error: "Unknown host" });
    }
    // CSRF: browsers always send Origin on cross-site state-changing requests and on WebSocket upgrades.
    const origin = req.headers.origin;
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.upgrade !== undefined;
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
    // On plain http HSTS would break the panel.
    hsts: https ? { maxAge: 180 * 24 * 3600, includeSubDomains: false } : false,
  });
  // Answers hold server details and player data: keep them out of browser and proxy caches.
  app.addHook("onSend", async (req, reply) => {
    if (req.url.startsWith("/api/") && !reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });
  await app.register(rateLimit, { global: false, keyGenerator: (req) => rateLimitKey(req.ip) });
  await app.register(cookie);
  await app.register(session, {
    secret: opts.sessionSecret,
    cookieName: "rcon_sid",
    store,
    saveUninitialized: false,
    rolling: true,
    // Not "auto" on plain http: it would silently turn SameSite=Strict into Lax.
    cookie: { httpOnly: true, sameSite: "strict", secure: https ? "auto" : false, maxAge: SESSION_TTL_MS, path: "/" },
  });
  // The live feed is push-only: nothing useful is ever sent to the panel.
  await app.register(websocket, { options: { maxPayload: 1024 } });

  app.decorateRequest("user", null);
  app.addHook("preHandler", async (req) => {
    const session = req.session;
    if (session?.userId && Date.now() - (session.signedInAt ??= Date.now()) > MAX_SESSION_MS) session.userId = undefined;
    req.user = session?.userId ? users.get(session.userId) : null;
  });

  // Join passwords (matches, tournaments, configs) are for the people running the games.
  app.addHook("preSerialization", async (req, _reply, payload) => (req.user && !runsGames(req.user) ? redactPasswords(payload) : payload));
}
