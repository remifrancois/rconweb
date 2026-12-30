import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "./context.js";

export function registerAuditRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  app.get("/api/audit", guard.can("audit.view"), async (req) => {
    const q = z
      .object({ limit: z.coerce.number().int().min(1).max(1000).default(200), serverId: z.coerce.number().int().positive().optional() })
      .parse(req.query);
    return audit.list(q);
  });
}
