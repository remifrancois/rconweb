import type { ServerHub } from "./hub.js";
import type { ServerRepo } from "./repos.js";
import type { LogSettingsRepo } from "./repos2.js";
import type { LiveTracker } from "./live.js";
import type { LogReceiver } from "./log-receiver.js";

export interface LogKeeperDeps {
  servers: ServerRepo;
  hub: ServerHub;
  live: LiveTracker;
  logSettings: LogSettingsRepo;
  receiver: LogReceiver | null;
  log?: (msg: string) => void;
}

/** Follows the logs again after a restart or a lost connection. Re-points logs at the receiver when a server stopped sending them (e.g. after a server restart). */
export function startLogKeeper(ctx: LogKeeperDeps, everyMs = 60_000, quietMs = 5 * 60_000): NodeJS.Timeout {
  const run = async () => {
    for (const { id } of ctx.logSettings.enabledServers()) {
      const server = ctx.servers.get(id);
      if (!server || ctx.hub.hasAuthFailure(id) || ctx.hub.isFollowing(id) || !ctx.hub.canStream(server)) continue;
      await ctx.hub.follow(server).catch((e: Error) => ctx.log?.(`${server.name}: ${e.message}`));
    }
    if (!ctx.receiver) return;
    for (const { id, secret } of ctx.logSettings.enabledServers()) {
      const server = ctx.servers.get(id);
      const status = ctx.hub.getStatus(id);
      const last = ctx.live.get(id).lastLogAt;
      if (server && ctx.hub.canStream(server)) continue;
      if (!server?.hasPassword || !status?.online || ctx.hub.hasAuthFailure(id)) continue;
      if (last && Date.now() - new Date(last).getTime() < quietMs) continue;
      await ctx.hub.execScript(server, ctx.receiver.enableCommands(server, secret));
    }
  };
  // Soon after start for the servers followed over RCON, then regularly.
  setTimeout(() => void run().catch((e: Error) => ctx.log?.(`log keeper: ${e.message}`)), 3_000).unref();
  const t = setInterval(() => void run().catch((e: Error) => ctx.log?.(`log keeper: ${e.message}`)), everyMs);
  t.unref?.();
  return t;
}
