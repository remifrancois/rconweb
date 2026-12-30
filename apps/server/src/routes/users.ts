import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hashPassword } from "../lib/crypto.js";
import { assertStrongPassword } from "../lib/password-rules.js";
import { credentials, idParam } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerUserRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, users, roles, store, feeds } = ctx;
  app.get("/api/users", guard.admin, async () => users.list());

  const roleEnum = z.string().max(64).refine((id) => roles.get(id) !== null, "Unknown role");

  app.post("/api/users", guard.admin, async (req, reply) => {
    const body = credentials.extend({ role: roleEnum }).parse(req.body);
    if (users.findForLogin(body.username)) return reply.code(409).send({ error: "Username already taken" });
    assertStrongPassword(body.password, body.username);
    const hash = await hashPassword(body.password);
    if (users.findForLogin(body.username)) return reply.code(409).send({ error: "Username already taken" });
    const u = users.create(body.username, hash, body.role);
    audit.add(req.user!.username, null, "user-create", `${u.username} (${u.roleName ?? u.role})`);
    return reply.code(201).send(u);
  });

  app.put("/api/users/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ role: roleEnum.optional(), password: z.string().min(10).max(256).optional() }).parse(req.body);
    const target = users.get(id);
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (body.password) assertStrongPassword(body.password, target.username);
    const passwordHash = body.password ? await hashPassword(body.password) : undefined;
    // Checked after the last await, so two requests can't each remove "the other" admin.
    if (users.get(id)?.role === "admin" && body.role && body.role !== "admin" && users.adminCount() <= 1) {
      return reply.code(400).send({ error: "Keep at least one admin" });
    }
    const u = users.update(id, { role: body.role, passwordHash });
    if (body.password || body.role) {
      store.destroyForUser(id);
      feeds.dropUser(id);
    }
    audit.add(req.user!.username, null, "user-update", `${target.username}${body.role ? ` role=${body.role}` : ""}${body.password ? " password" : ""}`);
    return u;
  });

  app.delete("/api/users/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const target = users.get(id);
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (target.id === req.user!.id) return reply.code(400).send({ error: "You cannot delete yourself" });
    if (target.role === "admin" && users.adminCount() <= 1) return reply.code(400).send({ error: "Keep at least one admin" });
    users.delete(id);
    store.destroyForUser(id);
    feeds.dropUser(id);
    audit.add(req.user!.username, null, "user-delete", target.username);
    return { ok: true };
  });
}
