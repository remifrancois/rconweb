import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { BUILTIN_PRESETS, GAMES, GAME_IDS, presetCommands, type GameId } from "@rcon/shared";
import { assertAllowed } from "../services/console-policy.js";
import { resolvePreset } from "../services/match.js";
import { idParam, handleMatchError, user } from "./shared.js";
import { requireCap } from "./capabilities.js";
import type { AppContext } from "./context.js";

const gameEnum = z.enum(GAME_IDS.filter((g) => GAMES[g].caps.presets) as [GameId, ...GameId[]]);

export function registerPresetRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, runScript } = ctx;
  const presetInput = z.object({
    name: z.string().trim().min(1).max(80),
    description: z.string().max(300).default(""),
    game: gameEnum,
    body: z.string().max(20_000),
  });

  /** A preset is console commands: writing one can't give more than the console does. */
  const parse = (req: FastifyRequest) => {
    const input = presetInput.parse(req.body);
    assertAllowed(req.user!, presetCommands(input.body), input.game);
    return input;
  };

  app.get("/api/presets", guard.signedIn, async () => ({ builtin: BUILTIN_PRESETS, saved: ctx.presets.list() }));

  app.post("/api/presets", guard.can("presets.manage"), async (req, reply) => {
    const p = ctx.presets.create(parse(req));
    audit.add(user(req), null, "preset-create", p.name);
    return reply.code(201).send(p);
  });

  app.put("/api/presets/:id", guard.can("presets.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.presets.update(id, parse(req));
    if (!p) return reply.code(404).send({ error: "Preset not found" });
    audit.add(user(req), null, "preset-update", p.name);
    return p;
  });

  app.delete("/api/presets/:id", guard.can("presets.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.presets.get(id);
    if (!p || !ctx.presets.delete(id)) return reply.code(404).send({ error: "Preset not found" });
    audit.add(user(req), null, "preset-delete", p.name);
    return { ok: true };
  });

  app.post("/api/servers/:id/preset", guard.can("servers.control", "matches.run"), async (req, reply) => {
    const server = ctx.loadServer(req);
    requireCap(server, "presets", "Presets");
    const { presetId } = z.object({ presetId: z.string().max(40) }).parse(req.body);
    try {
      return await runScript(req, server, `preset:${presetId}`, resolvePreset(ctx.presets, presetId, server));
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });
}
