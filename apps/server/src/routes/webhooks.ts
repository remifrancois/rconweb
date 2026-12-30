import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateWebhookUrl, WEBHOOK_EVENTS } from "../services/notify.js";
import { idParam, user } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerWebhookRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const webhookInput = z.object({
    name: z.string().trim().min(1).max(60),
    kind: z.enum(["discord", "json"]),
    url: z.string().max(500).optional(),
    events: z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).max(WEBHOOK_EVENTS.length),
    enabled: z.boolean().default(true),
  });

  app.get("/api/webhooks", guard.can("settings.manage"), async () => ({ webhooks: ctx.webhooks.list(), events: WEBHOOK_EVENTS }));

  app.post("/api/webhooks", guard.can("settings.manage"), async (req, reply) => {
    const body = webhookInput.parse(req.body);
    if (!body.url) return reply.code(400).send({ error: "URL required" });
    const w = ctx.webhooks.create({ ...body, url: validateWebhookUrl(body.kind, body.url), events: body.events as typeof WEBHOOK_EVENTS });
    audit.add(user(req), null, "webhook-create", `${w.name} (${w.urlHost})`);
    return reply.code(201).send(w);
  });

  app.put("/api/webhooks/:id", guard.can("settings.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = webhookInput.parse(req.body);
    const w = ctx.webhooks.update(id, { ...body, url: body.url ? validateWebhookUrl(body.kind, body.url) : undefined, events: body.events as typeof WEBHOOK_EVENTS });
    if (!w) return reply.code(404).send({ error: "Webhook not found" });
    audit.add(user(req), null, "webhook-update", w.name);
    return w;
  });

  app.delete("/api/webhooks/:id", guard.can("settings.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const w = ctx.webhooks.get(id);
    if (!w || !ctx.webhooks.delete(id)) return reply.code(404).send({ error: "Webhook not found" });
    audit.add(user(req), null, "webhook-delete", w.name);
    return { ok: true };
  });

  app.post("/api/webhooks/:id/test", guard.can("settings.manage"), async (req) => ({ ok: await ctx.notifier.test(idParam.parse(req.params).id) }));
}
