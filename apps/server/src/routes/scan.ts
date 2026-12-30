import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ScanResponse } from "@rcon/shared";
import { LAN_PORTS, LOCAL_PORTS, ScanError, exclusive, localNetworks, parseTargets, scanServers } from "../services/discovery.js";
import { user } from "./shared.js";
import type { AppContext } from "./context.js";

/** Scan page: find game servers on this machine or the private network, to add them in one click. Admin only. */
export function registerScanRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, servers, audit } = ctx;

  app.get("/api/scan/networks", guard.can("servers.manage"), async () => localNetworks());

  app.post("/api/scan", { ...guard.can("servers.manage"), config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({ mode: z.enum(["local", "subnet", "custom"]), target: z.string().max(2000).optional() }).parse(req.body);
    let hosts: string[];
    try {
      if (body.mode === "local") hosts = ["127.0.0.1"];
      else if (body.mode === "subnet") {
        const nets = localNetworks();
        const cidr = body.target ?? nets[0]?.cidr;
        if (!cidr || !nets.some((n) => n.cidr === cidr)) throw new ScanError("Pick one of this machine's networks");
        hosts = parseTargets(cidr);
      } else hosts = parseTargets(body.target ?? "");
    } catch (e) {
      if (e instanceof ScanError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
    const started = performance.now();
    try {
      const r = await exclusive(() => scanServers({ hosts, ports: body.mode === "local" ? LOCAL_PORTS : LAN_PORTS, existing: servers.list() }));
      const res: ScanResponse = { hosts: hosts.length, probes: r.probes, durationMs: Math.round(performance.now() - started), hits: r.hits };
      audit.add(user(req), null, "scan", `${body.mode}${body.target ? ` ${body.target}` : ""}: ${hosts.length} hosts, ${r.hits.length} servers found`);
      return res;
    } catch (e) {
      if (e instanceof ScanError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
  });
}
