import type { FastifyInstance } from "fastify";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { GAME_IDS, GAMES, type GameId } from "@rcon/shared";
import { MatchError } from "../services/match.js";
import { TournamentFlowError } from "../services/tournaments.js";
import { idParam, user } from "./shared.js";
import type { AppContext } from "./context.js";

const tmParams = z.object({ id: z.coerce.number().int().positive(), mid: z.string().regex(/^[A-Za-z0-9\-]{1,24}$/) });
/** Letters, digits, _ - . and inner spaces (Warcraft III map names have spaces). Launching a map on a server is stricter, see TournamentService.plan. */
const mapName = z.string().regex(/^[A-Za-z0-9_\-.][A-Za-z0-9_\-. ]{0,62}[A-Za-z0-9_\-.]$|^[A-Za-z0-9_\-.]$/, "Invalid map name");
const bestOf = z.union([z.literal(1), z.literal(3), z.literal(5)]);

const teamInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,16}$/),
  name: z.string().trim().min(1).max(32),
  tag: z.string().trim().max(8).optional(),
  seed: z.number().int().min(1).max(512),
  players: z.array(z.object({ name: z.string().trim().min(1).max(32), steamId: z.string().max(32).optional() })).max(10),
});

const tournamentInput = z.object({
  name: z.string().trim().min(1).max(80),
  game: z.enum(GAME_IDS as [GameId, ...GameId[]]),
  format: z.enum(["single-elim", "double-elim", "round-robin", "swiss"]),
  teams: z.array(teamInput).max(128),
  options: z.object({
    bestOf,
    finalBestOf: bestOf.optional(),
    grandFinalReset: z.boolean().optional(),
    thirdPlace: z.boolean().optional(),
    groups: z.number().int().min(1).max(16).optional(),
    swissRounds: z.number().int().min(1).max(12).optional(),
    mapPool: z.array(mapName).max(20),
  }),
  settings: z.object({
    presetId: z.string().max(40),
    knife: z.boolean(),
    serverIds: z.array(z.number().int().positive()).max(100),
    password: z.string().max(64),
    record: z.boolean(),
    autoAdvance: z.boolean(),
    playersPerTeam: z.number().int().min(1).max(10),
  }),
  lanEventId: z.number().int().positive().nullable(),
});

const mapResult = z.object({
  map: mapName,
  score1: z.number().int().min(0).max(99),
  score2: z.number().int().min(0).max(99),
  winnerId: z.string().max(16).nullable().optional(),
});

type TournamentInput = z.infer<typeof tournamentInput>;

/** Drops what the game cannot use: no map pool without maps, no server workflow settings without a launch workflow. */
function normalizeForGame(input: TournamentInput): TournamentInput {
  const caps = GAMES[input.game].caps;
  const options = caps.maps ? input.options : { ...input.options, mapPool: [] };
  const settings = caps.tournamentLaunch
    ? input.settings
    : { ...input.settings, knife: false, record: false, autoAdvance: false, serverIds: [], password: "" };
  return { ...input, options, settings };
}

function flowError(reply: FastifyReply, e: unknown) {
  if (e instanceof TournamentFlowError || e instanceof MatchError) return reply.code(e.statusCode).send({ error: e.message });
  throw e;
}

export function registerTournamentRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const flow = async <T>(reply: FastifyReply, fn: () => T | Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      return flowError(reply, e);
    }
  };

  app.get("/api/tournaments", guard.signedIn, async () => ctx.tournaments.list());

  app.get("/api/tournaments/:id", guard.signedIn, async (req, reply) => {
    const t = ctx.tournaments.get(idParam.parse(req.params).id);
    return t ?? reply.code(404).send({ error: "Tournament not found" });
  });

  app.post("/api/tournaments", guard.can("tournaments.manage"), async (req, reply) => {
    const t = ctx.tournaments.create(normalizeForGame(tournamentInput.parse(req.body)));
    audit.add(user(req), null, "tournament-create", t.name);
    return reply.code(201).send(t);
  });

  app.put("/api/tournaments/:id", guard.can("tournaments.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const existing = ctx.tournaments.get(id);
    if (!existing) return reply.code(404).send({ error: "Tournament not found" });
    const input = tournamentInput.parse(req.body);
    if (existing.status !== "draft") {
      // Once started only the name, settings and LAN link can change.
      Object.assign(input, { game: existing.game, format: existing.format, teams: existing.teams, options: existing.options });
    }
    Object.assign(input, normalizeForGame(input));
    const t = ctx.tournaments.update(id, input)!;
    audit.add(user(req), null, "tournament-update", t.name);
    ctx.hub.emit({ type: "tournament", id });
    return t;
  });

  app.delete("/api/tournaments/:id", guard.can("tournaments.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const t = ctx.tournaments.get(id);
    if (!t) return reply.code(404).send({ error: "Tournament not found" });
    if (t.data?.matches.some((m) => m.status === "live")) return reply.code(409).send({ error: "A game is live. End it first" });
    ctx.tournaments.delete(id);
    audit.add(user(req), null, "tournament-delete", t.name);
    return { ok: true };
  });

  app.post("/api/tournaments/:id/start", guard.can("tournaments.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return flow(reply, () => {
      const t = ctx.flow.start(id);
      audit.add(user(req), null, "tournament-start", t.name);
      return t;
    });
  });

  app.post("/api/tournaments/:id/reset", guard.can("tournaments.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return flow(reply, () => {
      const t = ctx.flow.reset(id);
      audit.add(user(req), null, "tournament-reset", t.name);
      return t;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/veto/start", guard.can("tournaments.run"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    return flow(reply, () => ctx.flow.vetoStart(id, mid));
  });

  app.post("/api/tournaments/:id/matches/:mid/veto", guard.can("tournaments.run"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = z.object({ team: z.union([z.literal(0), z.literal(1)]), map: mapName }).parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.vetoStep(id, mid, body.team, body.map);
      audit.add(user(req), null, "tournament-veto", `${t.name} ${mid}: team ${body.team + 1} ${body.map}`);
      return t;
    });
  });

  const launchQuery = z.object({ serverId: z.coerce.number().int().positive().optional(), map: mapName.optional() });

  /** Preview of the exact RCON workflow that "Start this game" will run. */
  app.get("/api/tournaments/:id/matches/:mid/plan", guard.can("tournaments.run"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const q = launchQuery.parse(req.query);
    return flow(reply, () => ctx.flow.plan(id, mid, q).plan);
  });

  app.post("/api/tournaments/:id/matches/:mid/launch", guard.can("tournaments.run"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = launchQuery.parse(req.body ?? {});
    return flow(reply, async () => {
      const res = await ctx.flow.launch(id, mid, body);
      const s = ctx.servers.get(res.plan.serverId);
      audit.add(user(req), res.plan.serverId, "tournament-launch", `${id}/${mid} map ${res.plan.mapIndex + 1}: ${res.plan.map} on ${s?.name}`);
      return res;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/map-result", guard.can("tournaments.run"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = mapResult.parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.recordMap(id, mid, body);
      audit.add(user(req), null, "tournament-map-result", `${id}/${mid} ${body.map} ${body.score1}-${body.score2}`);
      return t;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/result", guard.can("tournaments.manage"), async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = z.object({ maps: z.array(mapResult.extend({ winnerId: z.string().max(16).nullable() })).min(1).max(5) }).parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.reportManual(id, mid, body.maps);
      audit.add(user(req), null, "tournament-result", `${id}/${mid} ${body.maps.map((m) => `${m.map} ${m.score1}-${m.score2}`).join(", ")}`);
      return t;
    });
  });
}
