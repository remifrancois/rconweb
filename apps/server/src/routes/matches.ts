import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { handleMatchError, user } from "./shared.js";
import { requireCap } from "./capabilities.js";
import type { AppContext } from "./context.js";

export function registerMatchRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const matchInput = z.object({
    presetId: z.string().max(40),
    map: z
      .string()
      .regex(/^[A-Za-z0-9_\-.]{1,64}$/)
      .nullable()
      .default(null),
    team1: z.string().trim().max(32).default("Team A"),
    team2: z.string().trim().max(32).default("Team B"),
    readyNeeded: z.number().int().min(1).max(64),
    knife: z.boolean().default(false),
    password: z.string().max(64).optional(),
  });

  app.get("/api/servers/:id/match", guard.signedIn, async (req) => ctx.matches.get(ctx.loadServer(req).id));

  app.post("/api/servers/:id/match", guard.can("matches.run"), async (req, reply) => {
    const server = ctx.loadServer(req);
    requireCap(server, "match", "The match manager");
    const input = matchInput.parse(req.body);
    try {
      audit.add(user(req), server.id, "match-start", `${input.team1} vs ${input.team2} (${input.presetId}${input.map ? `, ${input.map}` : ""})`);
      return await ctx.matches.start(server, input);
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });

  app.post("/api/servers/:id/match/:action", guard.can("matches.run"), async (req, reply) => {
    const server = ctx.loadServer(req);
    requireCap(server, "match", "The match manager");
    const { action } = z.object({ action: z.enum(["force-start", "pause", "unpause", "end", "go-live", "swap"]) }).parse(req.params);
    try {
      audit.add(user(req), server.id, `match-${action}`, "");
      return await ctx.matches.control(server.id, action);
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });

  app.get("/api/matches", guard.signedIn, async () => ctx.matches.history(100));
}
