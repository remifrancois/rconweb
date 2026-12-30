import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SCHEDULE_KINDS } from "@rcon/shared";
import { LanError } from "../services/lan/util.js";
import { idParam, user } from "./shared.js";
import { loadEvent, loadOpenEvent, openEventOf } from "./lan-shared.js";
import type { AppContext } from "./context.js";

const scheduleInput = z.object({
  at: z.string().datetime({ offset: true }),
  title: z.string().trim().min(1).max(80),
  kind: z.enum(SCHEDULE_KINDS),
  description: z.string().trim().max(500).default(""),
  tournamentId: z.number().int().positive().nullable().default(null),
  matchId: z.string().regex(/^[A-Za-z0-9\-]{1,24}$/).nullable().default(null),
  announceMin: z.number().int().min(0).max(1440).nullable().default(null),
});

const announcementInput = z.object({
  title: z.string().trim().max(80).default(""),
  body: z.string().trim().min(1).max(4000),
  pinned: z.boolean().default(false),
});

/** Event timeline (reminders fire from the scheduler tick) and the announcements feed. Operators edit; viewers read. */
export function registerLanScheduleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, lanx } = ctx;

  app.get("/api/lan/:id/schedule", guard.signedIn, async (req) => lanx.extras.schedule(loadEvent(ctx, req).id));

  app.post("/api/lan/:id/schedule", guard.can("lan.run"), async (req, reply) => {
    const ev = loadOpenEvent(ctx, req);
    const item = lanx.extras.addScheduleItem(ev.id, scheduleInput.parse(req.body));
    audit.add(user(req), null, "lan-schedule-add", `${ev.name}: ${item.title}`);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return reply.code(201).send(item);
  });

  app.put("/api/lan/schedule/:id", guard.can("lan.run"), async (req) => {
    const cur = lanx.extras.scheduleItem(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Item not found", 404);
    openEventOf(ctx, cur.eventId);
    const item = lanx.extras.updateScheduleItem(cur.id, scheduleInput.parse(req.body))!;
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return item;
  });

  app.delete("/api/lan/schedule/:id", guard.can("lan.run"), async (req) => {
    const cur = lanx.extras.scheduleItem(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Item not found", 404);
    openEventOf(ctx, cur.eventId);
    lanx.extras.deleteScheduleItem(cur.id);
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return { ok: true };
  });

  app.get("/api/lan/:id/announcements", guard.signedIn, async (req) => lanx.extras.announcements(loadEvent(ctx, req).id));

  app.post("/api/lan/:id/announcements", guard.can("lan.run"), async (req, reply) => {
    const ev = loadOpenEvent(ctx, req);
    const a = lanx.extras.addAnnouncement(ev.id, announcementInput.parse(req.body));
    audit.add(user(req), null, "lan-announce", `${ev.name}: ${a.title || a.body.slice(0, 60)}`);
    ctx.hub.emit({ type: "lan", id: ev.id });
    return reply.code(201).send(a);
  });

  app.put("/api/lan/announcements/:id", guard.can("lan.run"), async (req) => {
    const cur = lanx.extras.announcement(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Announcement not found", 404);
    openEventOf(ctx, cur.eventId);
    const a = lanx.extras.updateAnnouncement(cur.id, announcementInput.parse(req.body))!;
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return a;
  });

  app.delete("/api/lan/announcements/:id", guard.can("lan.run"), async (req) => {
    const cur = lanx.extras.announcement(idParam.parse(req.params).id);
    if (!cur) throw new LanError("Announcement not found", 404);
    openEventOf(ctx, cur.eventId);
    lanx.extras.deleteAnnouncement(cur.id);
    ctx.hub.emit({ type: "lan", id: cur.eventId });
    return { ok: true };
  });
}
