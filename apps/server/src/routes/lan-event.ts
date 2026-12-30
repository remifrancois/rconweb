import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MAX_SEAT_COLS, MAX_SEAT_ROWS } from "@rcon/shared";
import { callActive } from "../services/lan/calls.js";
import { LanError } from "../services/lan/util.js";
import { user } from "./shared.js";
import { loadEvent, loadOpenEvent } from "./lan-shared.js";
import type { AppContext } from "./context.js";

const settingsInput = z
  .object({
    rules: z.string().max(20_000).default(""),
    seatRows: z.number().int().min(1).max(MAX_SEAT_ROWS),
    seatCols: z.number().int().min(1).max(MAX_SEAT_COLS),
    teamMin: z.number().int().min(1).max(20),
    teamMax: z.number().int().min(1).max(20),
    autoPublishMin: z.number().int().min(0).max(1440),
  })
  .refine((s) => s.teamMin <= s.teamMax, { message: "teamMin must not exceed teamMax", path: ["teamMin"] });

/** Event settings, rules, results/archive and the static public export. Admins change settings and publish; viewers read. */
export function registerLanEventRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, lanx } = ctx;

  app.get("/api/lan/:id/settings", guard.signedIn, async (req) => {
    const ev = loadEvent(ctx, req);
    return lanx.extras.settings(ev.id, ev.name);
  });

  app.put("/api/lan/:id/settings", guard.can("lan.manage"), async (req) => {
    const ev = loadOpenEvent(ctx, req);
    const body = settingsInput.parse(req.body);
    const rows = lanx.extras.settings(ev.id, ev.name);
    const occupied = ctx.lan.players(ev.id).filter((p) => p.seat);
    const bad = occupied.find((p) => {
      const m = /^([A-Z])(\d+)$/.exec(p.seat.toUpperCase());
      return m && (m[1]!.charCodeAt(0) - 65 >= body.seatRows || Number(m[2]) > body.seatCols);
    });
    if (bad && (body.seatRows < rows.seatRows || body.seatCols < rows.seatCols)) throw new LanError(`Seat ${bad.seat} (${bad.name}) would fall outside the smaller room plan`, 409);
    lanx.extras.saveSettings(ev.id, body);
    audit.add(user(req), null, "lan-settings", ev.name);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return lanx.extras.settings(ev.id, ev.name);
  });

  app.get("/api/lan/:id/results", guard.signedIn, async (req) => lanx.results.current(loadEvent(ctx, req).id));

  /** Freezes the archive (podiums, MVPs, demos) and locks the event against further changes. */
  app.post("/api/lan/:id/close", guard.can("lan.manage"), async (req) => {
    const ev = loadEvent(ctx, req);
    const r = lanx.results.close(ev.id);
    audit.add(user(req), null, "lan-close", ev.name);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return r;
  });

  app.post("/api/lan/:id/reopen", guard.can("lan.manage"), async (req) => {
    const ev = loadEvent(ctx, req);
    lanx.results.reopen(ev.id);
    audit.add(user(req), null, "lan-reopen", ev.name);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return { ok: true };
  });

  app.post("/api/lan/:id/publish", guard.can("lan.manage"), async (req) => {
    const ev = loadEvent(ctx, req);
    const info = lanx.publisher.publish(ev.id);
    audit.add(user(req), null, "lan-publish", `${ev.name} → ${info.slug}`);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return info;
  });

  app.get("/api/lan/:id/public.zip", guard.can("lan.manage"), async (req, reply) => {
    const ev = loadEvent(ctx, req);
    const z = lanx.publisher.zip(ev.id);
    audit.add(user(req), null, "lan-publish-zip", ev.name);
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="${z.name}"`)
      .header("cache-control", "no-store")
      .send(z.data);
  });

  /** Extras for the wall and "Now playing" screens, in one call. */
  app.get("/api/lan/:id/screen", guard.signedIn, async (req) => {
    const ev = loadEvent(ctx, req);
    const now = new Date();
    const players = ctx.lan.players(ev.id);
    const s = lanx.extras.settings(ev.id, ev.name);
    return {
      now: now.toISOString(),
      closed: !!s.closedAt,
      schedule: lanx.extras.schedule(ev.id),
      calls: lanx.extras.calls(ev.id, 10).map((c) => ({ ...c, active: callActive(c, now) })),
      announcements: lanx.extras.announcements(ev.id).slice(0, 5),
      seating: { rows: s.seatRows, cols: s.seatCols, seats: players.filter((p) => p.seat).map((p) => ({ seat: p.seat, name: p.name, team: p.team })) },
    };
  });
}
