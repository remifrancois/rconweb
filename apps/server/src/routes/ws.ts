import type { FastifyInstance } from "fastify";
import type { WsEvent } from "@rcon/shared";
import { requireRole, type AppContext } from "./context.js";

export function registerWsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { hub } = ctx;

  app.get("/api/ws", { websocket: true, preHandler: requireRole("viewer") }, (socket, req) => {
    const send = (event: WsEvent) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(event));
    };
    for (const status of hub.allStatuses()) send({ type: "status", status });
    hub.events.on("event", send);
    const ping = setInterval(() => socket.ping(), 30_000);
    socket.on("close", () => {
      clearInterval(ping);
      hub.events.off("event", send);
    });
    // The socket is push-only; ignore anything the client sends.
    socket.on("message", () => undefined);
    void req;
  });
}
