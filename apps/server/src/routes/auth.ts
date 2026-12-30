import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { DUMMY_HASH, hashPassword, needsRehash, verifyPassword } from "../lib/crypto.js";
import { assertStrongPassword } from "../lib/password-rules.js";
import { RECONNECT } from "../services/live-feeds.js";
import { credentials } from "./shared.js";
import type { AppContext } from "./context.js";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest();
const sameSecret = (a: string, b: string) => crypto.timingSafeEqual(sha256(a), sha256(b));

/** Starts a signed-in session under a new session id (no session fixation). */
async function signIn(req: FastifyRequest, userId: number): Promise<void> {
  await req.session.regenerate();
  req.session.userId = userId;
  req.session.signedInAt = Date.now();
}

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { audit, users, demoAccounts, feeds, guard, setupCode, store } = ctx;
  app.get("/api/auth/state", async (req) => {
    const setupRequired = users.count() === 0;
    return {
      setupRequired,
      setupCodeRequired: setupRequired && setupCode ? true : undefined,
      user: req.user,
      demo: demoAccounts ? demoAccounts.map((u) => ({ username: u, role: users.findForLogin(u)?.user.role ?? null })) : undefined,
    };
  });

  const authLimit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/auth/setup", authLimit, async (req, reply) => {
    const body = credentials.extend({ code: z.string().max(64).optional() }).parse(req.body);
    if (users.count() > 0) return reply.code(409).send({ error: "Setup already done" });
    if (setupCode && !sameSecret(body.code?.trim() ?? "", setupCode)) return reply.code(403).send({ error: "Wrong setup code. It is printed in the panel's log at startup" });
    assertStrongPassword(body.password, body.username);
    const user = users.createFirstAdmin(body.username, await hashPassword(body.password));
    if (!user) return reply.code(409).send({ error: "Setup already done" });
    await signIn(req, user.id);
    audit.add(user.username, null, "setup", "first admin created");
    return { user };
  });

  if (demoAccounts) {
    app.log.warn("DEMO MODE: password-less sign-in is enabled for " + demoAccounts.join(", "));
    app.post("/api/auth/demo", authLimit, async (req, reply) => {
      const { username } = z.object({ username: z.enum(demoAccounts as [string, ...string[]]).default(demoAccounts[0]!) }).parse(req.body ?? {});
      const found = users.findForLogin(username);
      if (!found) return reply.code(404).send({ error: "Demo account not found" });
      await signIn(req, found.user.id);
      audit.add(found.user.username, null, "demo-login", req.ip);
      return { user: found.user };
    });
  }

  app.post("/api/auth/login", authLimit, async (req, reply) => {
    const body = z.object({ username: z.string().max(64), password: z.string().max(256) }).parse(req.body);
    const found = users.findForLogin(body.username.trim());
    const ok = (await verifyPassword(body.password, found?.hash ?? DUMMY_HASH)) && !!found;
    if (!ok || !found) {
      audit.add(body.username.slice(0, 32), null, "login-failed", req.ip);
      return reply.code(401).send({ error: "Invalid username or password" });
    }
    // Hashes made with older, cheaper settings are upgraded while the password is at hand.
    if (needsRehash(found.hash)) users.replaceHash(found.user.id, found.hash, await hashPassword(body.password));
    await signIn(req, found.user.id);
    audit.add(found.user.username, null, "login", req.ip);
    return { user: found.user };
  });

  app.post("/api/auth/logout", async (req) => {
    feeds.dropSession(req.session.sessionId);
    await req.session.destroy();
    return { ok: true };
  });

  /** Anyone can change their own password; every other session of the account is signed out. */
  app.post("/api/auth/password", { ...guard.signedIn, ...authLimit }, async (req, reply) => {
    const body = z.object({ currentPassword: z.string().max(256), newPassword: credentials.shape.password }).parse(req.body);
    const { user, hash } = users.findForLogin(req.user!.username)!;
    if (demoAccounts?.includes(user.username)) return reply.code(403).send({ error: "Demo accounts have no password" });
    if (!(await verifyPassword(body.currentPassword, hash))) {
      audit.add(user.username, null, "password-change-failed", req.ip);
      return reply.code(400).send({ error: "The current password is wrong" });
    }
    assertStrongPassword(body.newPassword, user.username);
    users.update(user.id, { passwordHash: await hashPassword(body.newPassword) });
    const previous = req.session.sessionId;
    await signIn(req, user.id);
    await req.session.save();
    store.destroyForUser(user.id, req.session.sessionId);
    // This browser only has to reconnect with its new session; the others are signed out.
    feeds.dropSession(previous, RECONNECT);
    feeds.dropUser(user.id);
    audit.add(user.username, null, "password-change", "");
    return { ok: true };
  });
}
