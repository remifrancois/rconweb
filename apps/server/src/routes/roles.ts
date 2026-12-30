import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PERMISSIONS } from "@rcon/shared";
import { user } from "./shared.js";
import type { AppContext } from "./context.js";

/** Custom roles. Only administrators: whoever edits roles could give themselves any right. */
export function registerRoleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, roles, hub } = ctx;
  const roleParam = z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/) });
  const roleInput = z.object({
    name: z.string().trim().min(2).max(40).regex(/^[^\u0000-\u001f\u007f]+$/, "Invalid name"),
    description: z.string().trim().max(300).default(""),
    permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
  });

  app.get("/api/roles", guard.admin, async () => roles.list());

  app.post("/api/roles", guard.admin, async (req, reply) => {
    const input = roleInput.parse(req.body);
    if (roles.nameTaken(input.name)) return reply.code(409).send({ error: "A role with this name already exists" });
    const role = roles.create(`role-${crypto.randomUUID()}`, input);
    audit.add(user(req), null, "role-create", `${role.name}: ${role.permissions.join(", ")}`);
    return reply.code(201).send(role);
  });

  app.put("/api/roles/:id", guard.admin, async (req, reply) => {
    const { id } = roleParam.parse(req.params);
    const input = roleInput.parse(req.body);
    const existing = roles.get(id);
    if (!existing) return reply.code(404).send({ error: "Role not found" });
    if (existing.builtin) return reply.code(400).send({ error: "Built-in roles can't be changed. Copy it to make your own" });
    if (roles.nameTaken(input.name, id)) return reply.code(409).send({ error: "A role with this name already exists" });
    const role = roles.update(id, input)!;
    audit.add(user(req), null, "role-update", `${role.name}: ${role.permissions.join(", ")}`);
    // Rights are read on every request and live event, so they already apply; pages only have to redraw.
    hub.emit({ type: "roles-changed" });
    return role;
  });

  app.delete("/api/roles/:id", guard.admin, async (req, reply) => {
    const { id } = roleParam.parse(req.params);
    const existing = roles.get(id);
    if (!existing) return reply.code(404).send({ error: "Role not found" });
    if (existing.builtin) return reply.code(400).send({ error: "Built-in roles can't be deleted" });
    if (!roles.delete(id)) return reply.code(409).send({ error: "Some users still have this role. Give them another one first" });
    audit.add(user(req), null, "role-delete", existing.name);
    return { ok: true };
  });
}
