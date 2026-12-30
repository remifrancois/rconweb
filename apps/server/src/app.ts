import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { AppOptions } from "./options.js";
import { registerPlugins } from "./plugins.js";
import { createContext } from "./composition.js";
import { pruneHistory } from "./lib/retention.js";
import { registerRoutes } from "./routes/index.js";
import type { AppContext } from "./routes/context.js";
import type { ServerHub } from "./services/hub.js";
import type { TournamentService } from "./services/tournaments.js";
import { startLogKeeper } from "./services/log-keeper.js";
import { wireNotificationTriggers } from "./services/notify-triggers.js";

export type { AppOptions } from "./options.js";

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; hub: ServerHub; ctx: AppContext; tournaments: TournamentService }> {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 64 * 1024,
    // X-Forwarded-* is only believed when a proxy is declared, and only from that proxy.
    trustProxy: opts.panelUrl ? (opts.trustedProxies ?? "loopback") : false,
  });
  const ctx = await createContext(app, opts);
  const { hub, receiver, matches, scheduler } = ctx;

  await registerPlugins(app, opts, ctx.store, ctx.users);
  if (ctx.demoAccounts) app.log.warn("DEMO MODE: password-less sign-in is enabled for " + ctx.demoAccounts.join(", "));
  registerRoutes(app, ctx);
  wireNotificationTriggers(hub, ctx.servers, ctx.notifier);

  // Static web app and SPA fallback come last so they never shadow an API route.
  if (opts.webDist && fs.existsSync(path.join(opts.webDist, "index.html"))) {
    await app.register(fastifyStatic, { root: opts.webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.method !== "GET") return reply.code(404).send({ error: "Not found" });
      return reply.sendFile("index.html");
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "Not found" }));
  }

  if (receiver) {
    app.addHook("onReady", async () => receiver.start());
    app.addHook("onClose", async () => receiver.stop());
  }
  matches.restore();
  if (opts.retentionDays) {
    const days = opts.retentionDays;
    pruneHistory(opts.db, days);
    const daily = setInterval(() => pruneHistory(opts.db, days), 24 * 3600_000);
    daily.unref();
    app.addHook("onClose", async () => clearInterval(daily));
  }
  app.addHook("onClose", async () => matches.stop());
  if (opts.startPoller !== false) {
    let keeper: NodeJS.Timeout | null = null;
    app.addHook("onReady", async () => {
      hub.start();
      scheduler.start();
      keeper = startLogKeeper({ ...ctx, log: (m) => app.log.warn(m) });
    });
    app.addHook("onClose", async () => {
      hub.stop();
      scheduler.stop();
      if (keeper) clearInterval(keeper);
    });
  }

  return { app, hub, ctx, tournaments: ctx.flow };
}
