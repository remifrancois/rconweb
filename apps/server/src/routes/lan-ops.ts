import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LanError } from "../services/lan/util.js";
import { callActive } from "../services/lan/calls.js";
import { idParam, user } from "./shared.js";
import { loadEvent, loadOpenEvent } from "./lan-shared.js";
import type { AppContext } from "./context.js";

const oneLineText = (max: number) => z.string().trim().max(max).regex(/^[^\r\n]*$/, "One line only");

const callInput = z.object({
  tournamentId: z.number().int().positive().nullable().default(null),
  matchId: z.string().regex(/^[A-Za-z0-9\-]{1,24}$/).nullable().default(null),
  team1: oneLineText(40).default(""),
  team2: oneLineText(40).default(""),
  text: oneLineText(80).default(""),
  serverId: z.number().int().positive().nullable().default(null),
  seats: oneLineText(60).nullable().default(null),
  allServers: z.boolean().default(false),
  ttlMin: z.number().int().min(1).max(120).default(10),
});

const seatInput = z.object({
  assignments: z
    .array(z.object({ playerId: z.number().int().positive(), seat: z.string().trim().toUpperCase().max(4) }))
    .min(1)
    .max(500),
});

/** Match calls (operators) and seating (operators). Viewers can read both. */
export function registerLanOpsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, lanx } = ctx;

  app.get("/api/lan/:id/calls", guard.signedIn, async (req) => {
    const now = new Date();
    return lanx.extras.calls(loadEvent(ctx, req).id).map((c) => ({ ...c, active: callActive(c, now) }));
  });

  app.post("/api/lan/:id/calls", guard.can("lan.run"), async (req, reply) => {
    const ev = loadOpenEvent(ctx, req);
    const { call, said } = await lanx.calls.call(ev.id, callInput.parse(req.body), user(req));
    ctx.hub.emit({ type: "lan", id: ev.id });
    return reply.code(201).send({ ...call, active: true, said });
  });

  app.post("/api/lan/calls/:id/ack", guard.can("lan.run"), async (req) => {
    const cur = lanx.extras.call(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Call not found", 404);
    const c = lanx.extras.ackCall(cur.id, new Date().toISOString())!;
    audit.add(user(req), null, "lan-call-ack", `${c.team1} vs ${c.team2}`);
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return { ...c, active: false };
  });

  app.put("/api/lan/:id/seating", guard.can("lan.run"), async (req) => {
    const ev = loadOpenEvent(ctx, req);
    const s = lanx.extras.settings(ev.id, ev.name);
    const players = lanx.seating.assign(ev.id, { rows: s.seatRows, cols: s.seatCols }, seatInput.parse(req.body).assignments);
    audit.add(user(req), null, "lan-seating", ev.name);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return players;
  });

  /** Re-captures the rank counters that MVPs are measured from (also done automatically when the event starts). */
  app.post("/api/lan/:id/baseline", guard.can("lan.run"), async (req) => {
    const ev = loadOpenEvent(ctx, req);
    const n = lanx.results.captureBaseline(ev.id);
    audit.add(user(req), null, "lan-baseline", `${ev.name}: ${n} players`);
    return { players: n };
  });
}
