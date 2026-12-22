import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../lib/crypto.js";
import { credentials } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { audit, users, demoAccounts } = ctx;
  app.get("/api/auth/state", async (req) => ({
    setupRequired: users.count() === 0,
    user: req.user,
    demo: demoAccounts ? demoAccounts.map((u) => ({ username: u, role: users.findForLogin(u)?.user.role ?? null })) : undefined,
  }));

  const authLimit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/auth/setup", authLimit, async (req, reply) => {
    const body = credentials.parse(req.body);
    const user = users.createFirstAdmin(body.username, hashPassword(body.password));
    if (!user) return reply.code(409).send({ error: "Setup already done" });
    await req.session.regenerate();
    req.session.userId = user.id;
    audit.add(user.username, null, "setup", "first admin created");
    return { user };
  });

  if (demoAccounts) {
    app.log.warn("DEMO MODE: password-less sign-in is enabled for " + demoAccounts.join(", "));
    app.post("/api/auth/demo", authLimit, async (req, reply) => {
      const { username } = z.object({ username: z.enum(demoAccounts as [string, ...string[]]).default(demoAccounts[0]!) }).parse(req.body ?? {});
      const found = users.findForLogin(username);
      if (!found) return reply.code(404).send({ error: "Demo account not found" });
      await req.session.regenerate();
      req.session.userId = found.user.id;
      audit.add(found.user.username, null, "demo-login", req.ip);
      return { user: found.user };
    });
  }

  app.post("/api/auth/login", authLimit, async (req, reply) => {
    const body = z.object({ username: z.string().max(64), password: z.string().max(256) }).parse(req.body);
    const found = users.findForLogin(body.username.trim());
    const ok = verifyPassword(body.password, found?.hash ?? DUMMY_HASH) && !!found;
    if (!ok || !found) {
      audit.add(body.username.slice(0, 32), null, "login-failed", req.ip);
      return reply.code(401).send({ error: "Invalid username or password" });
    }
    await req.session.regenerate();
    req.session.userId = found.user.id;
    audit.add(found.user.username, null, "login", req.ip);
    return { user: found.user };
  });

  app.post("/api/auth/logout", async (req) => {
    await req.session.destroy();
    return { ok: true };
  });
}
