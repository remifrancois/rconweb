import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hasPermission, REG_STATUSES, parseRegistrationCsv } from "@rcon/shared";
import { LanError } from "../services/lan/util.js";
import { idParam, user } from "./shared.js";
import { loadEvent, loadOpenEvent, openEventOf } from "./lan-shared.js";
import type { AppContext } from "./context.js";

const line = (max: number) => z.string().trim().max(max).regex(/^[^\r\n]*$/, "One line only");

const regInput = z.object({
  team: line(40).pipe(z.string().min(1)),
  tag: line(8).default(""),
  contact: line(120).default(""),
  tournamentId: z.number().int().positive().nullable().default(null),
  note: z.string().trim().max(500).default(""),
  players: z.array(z.object({ name: line(32), steamId: line(32).default("") })).max(20),
});

/** Team registrations: operators enter or import them, check rosters and accept them into the event. Viewers can read. */
export function registerLanRegistrationRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, lanx } = ctx;
  const regs = lanx.regs;

  app.get("/api/lan/:id/registrations", guard.signedIn, async (req) => {
    const list = regs.list(loadEvent(ctx, req).id);
    // Phone numbers, e-mails and notes are for the organisers.
    return !hasPermission(req.user, "lan.run") ? list.map((r) => ({ ...r, contact: "", note: "" })) : list;
  });

  app.post("/api/lan/:id/registrations", guard.can("lan.run"), async (req, reply) => {
    const ev = loadOpenEvent(ctx, req);
    const r = regs.add(ev.id, regInput.parse(req.body));
    audit.add(user(req), null, "lan-registration-add", `${ev.name}: ${r.team}`);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return reply.code(201).send(r);
  });

  /** CSV: one player per line, `team,player,steamid[,tag,contact]`. */
  app.post("/api/lan/:id/registrations/import", guard.can("lan.run"), async (req, reply) => {
    const ev = loadOpenEvent(ctx, req);
    const { csv } = z.object({ csv: z.string().max(60_000) }).parse(req.body);
    const drafts = parseRegistrationCsv(csv);
    if (!drafts.length) throw new LanError("No registrations found in the CSV", 400);
    if (drafts.length > 200) throw new LanError("Too many teams in one import (200 max)", 400);
    const added = drafts.map((d) => regs.add(ev.id, regInput.parse({ ...d, tournamentId: null, note: "" })));
    audit.add(user(req), null, "lan-registration-import", `${ev.name}: ${added.length} teams`);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return reply.code(201).send({ added: added.length });
  });

  app.put("/api/lan/registrations/:id", guard.can("lan.run"), async (req) => {
    const cur = regs.get(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Registration not found", 404);
    openEventOf(ctx, cur.eventId);
    const r = regs.update(cur.id, regInput.parse(req.body))!;
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return r;
  });

  /** Accepting creates the LAN players (check-in list); a roster with issues needs `force`. */
  app.post("/api/lan/registrations/:id/status", guard.can("lan.run"), async (req) => {
    const cur = regs.get(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Registration not found", 404);
    openEventOf(ctx, cur.eventId);
    const body = z.object({ status: z.enum(REG_STATUSES), force: z.boolean().default(false) }).parse(req.body);
    const r = regs.setStatus(cur.id, body.status, body.force)!;
    audit.add(user(req), null, "lan-registration-status", `${r.team}: ${body.status}`);
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return r;
  });

  app.delete("/api/lan/registrations/:id", guard.can("lan.run"), async (req) => {
    const cur = regs.get(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Registration not found", 404);
    openEventOf(ctx, cur.eventId);
    regs.delete(cur.id);
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return { ok: true };
  });
}
