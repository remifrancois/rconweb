import type { FastifyInstance } from "fastify";
import { checkBearer, renderMetrics } from "../services/metrics.js";
import type { AppContext } from "./context.js";

export function registerMetricsRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get("/metrics", async (req, reply) => {
    // Disabled unless METRICS_TOKEN is set; Prometheus sends it as a bearer token.
    if (!ctx.metricsToken) return reply.code(404).send({ error: "Not found" });
    if (!checkBearer(req.headers.authorization, ctx.metricsToken)) {
      return reply.code(401).header("www-authenticate", 'Bearer realm="metrics"').send({ error: "Unauthorized" });
    }
    return reply.type("text/plain; version=0.0.4").send(
      renderMetrics({
        servers: () => ctx.servers.list(),
        status: (sid) => ctx.hub.getStatus(sid),
        match: (sid) => ctx.matches.get(sid),
        counters: () => ({ ...ctx.hub.stats, logLines: ctx.live.lineCount }),
      }),
    );
  });
}
