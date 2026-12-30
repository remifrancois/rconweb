import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sayCommand } from "../services/scheduler.js";
import { idParam, oneLine, serverIds, user } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerMessageRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const messageInput = z.object({
    text: oneLine,
    intervalMin: z.number().int().min(1).max(1440).nullable().default(null),
    serverIds: serverIds.default([]),
    enabled: z.boolean().default(true),
  });

  app.get("/api/messages", guard.signedIn, async () => ctx.messages.list());

  app.post("/api/messages", guard.can("chat.send"), async (req, reply) => {
    const m = ctx.messages.create(messageInput.parse(req.body));
    audit.add(user(req), null, "message-create", m.text);
    return reply.code(201).send(m);
  });

  app.put("/api/messages/:id", guard.can("chat.send"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const m = ctx.messages.update(id, messageInput.parse(req.body));
    if (!m) return reply.code(404).send({ error: "Message not found" });
    audit.add(user(req), null, "message-update", m.text);
    return m;
  });

  app.delete("/api/messages/:id", guard.can("chat.send"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!ctx.messages.delete(id)) return reply.code(404).send({ error: "Message not found" });
    audit.add(user(req), null, "message-delete", String(id));
    return { ok: true };
  });

  app.post("/api/messages/:id/send", guard.can("chat.send"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ serverIds: serverIds.optional() }).parse(req.body ?? {});
    const m = ctx.messages.get(id);
    if (!m) return reply.code(404).send({ error: "Message not found" });
    const targets = body.serverIds?.length ? body.serverIds : m.serverIds;
    if (!targets.length) return reply.code(400).send({ error: "Pick at least one server" });
    ctx.messages.markSent(id, new Date().toISOString());
    return { results: await ctx.scheduler.sendTo(targets, [sayCommand(m.text)], `message:${user(req)}`, m.text) };
  });
}
