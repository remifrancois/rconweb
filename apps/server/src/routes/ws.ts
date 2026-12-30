import type { FastifyInstance } from "fastify";
import { requireRole, type AppContext } from "./context.js";

export function registerWsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { hub, feeds } = ctx;
  hub.events.on("event", (e) => feeds.broadcast(e));

  app.get("/api/ws", { websocket: true, preHandler: requireRole("viewer") }, (socket, req) => {
    const feed = { socket, userId: req.user!.id, sessionId: req.session.sessionId };
    feeds.add(feed);
    for (const status of hub.allStatuses()) feeds.send(feed, { type: "status", status });
    const check = setInterval(() => feeds.check(feed), ctx.feedCheckMs);
    socket.on("close", () => {
      clearInterval(check);
      feeds.remove(feed);
    });
    // An oversized message makes the socket fail; the close event follows.
    socket.on("error", () => undefined);
    // The socket is push-only; ignore anything the client sends.
    socket.on("message", () => undefined);
  });
}
