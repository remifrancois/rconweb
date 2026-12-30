import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { presetCommands } from "@rcon/shared";
import { assertAllowed } from "../services/console-policy.js";
import { idParam, serverIds, user } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerScheduleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const scheduleInput = z
    .object({
      name: z.string().trim().min(1).max(80),
      kind: z.enum(["daily", "interval"]),
      time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM")
        .nullable()
        .default(null),
      intervalMin: z.number().int().min(1).max(10_080).nullable().default(null),
      serverIds: serverIds.min(1),
      commands: z.string().min(1).max(10_000),
      enabled: z.boolean().default(true),
    })
    .refine((s) => (s.kind === "daily" ? !!s.time : !!s.intervalMin), "Daily schedules need a time, interval schedules need minutes")
    .refine((s) => presetCommands(s.commands).length > 0, "Add at least one command");

  /** Scheduled commands follow the same rules as the console, on every server they target. */
  const parse = (req: FastifyRequest) => {
    const input = scheduleInput.parse(req.body);
    for (const id of input.serverIds) {
      const server = ctx.servers.get(id);
      if (server) assertAllowed(req.user!, presetCommands(input.commands), server.game);
    }
    return input;
  };

  app.get("/api/schedules", guard.signedIn, async () => ctx.schedules.list());

  app.post("/api/schedules", guard.can("schedules.manage"), async (req, reply) => {
    const s = ctx.schedules.create(parse(req));
    audit.add(user(req), null, "schedule-create", `${s.name}: ${s.commands}`);
    return reply.code(201).send(s);
  });

  app.put("/api/schedules/:id", guard.can("schedules.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.update(id, parse(req));
    if (!s) return reply.code(404).send({ error: "Schedule not found" });
    audit.add(user(req), null, "schedule-update", `${s.name}: ${s.commands}`);
    return s;
  });

  app.delete("/api/schedules/:id", guard.can("schedules.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.get(id);
    if (!s || !ctx.schedules.delete(id)) return reply.code(404).send({ error: "Schedule not found" });
    audit.add(user(req), null, "schedule-delete", s.name);
    return { ok: true };
  });

  app.post("/api/schedules/:id/run", guard.can("schedules.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.get(id);
    if (!s) return reply.code(404).send({ error: "Schedule not found" });
    ctx.schedules.markRun(id, new Date().toISOString());
    return { results: await ctx.scheduler.sendTo(s.serverIds, presetCommands(s.commands), `schedule-run:${user(req)}`, s.name) };
  });
}
