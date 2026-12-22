import type { FastifyRequest } from "fastify";
import type { LanEvent } from "@rcon/shared";
import { LanError } from "../services/lan/util.js";
import { idParam } from "./shared.js";
import type { AppContext } from "./context.js";

/** The event of `:id`, or 404. */
export function loadEvent(ctx: AppContext, req: FastifyRequest): LanEvent {
  const ev = ctx.lan.get(idParam.parse(req.params).id);
  if (!ev) throw new LanError("Event not found", 404);
  return ev;
}

/** Like loadEvent, but 409 when the event is closed (its archive is frozen). */
export function loadOpenEvent(ctx: AppContext, req: FastifyRequest): LanEvent {
  return assertOpen(ctx, loadEvent(ctx, req));
}

export function assertOpen(ctx: AppContext, ev: LanEvent): LanEvent {
  if (ctx.lanx.extras.settings(ev.id, ev.name).closedAt) throw new LanError("The event is closed. Reopen it to change it.", 409);
  return ev;
}

/** Event id owning a row, for routes addressed by the row id. */
export function openEventOf(ctx: AppContext, eventId: number | undefined): LanEvent {
  const ev = eventId === undefined ? null : ctx.lan.get(eventId);
  if (!ev) throw new LanError("Not found", 404);
  return assertOpen(ctx, ev);
}
