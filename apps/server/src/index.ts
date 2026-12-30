import crypto from "node:crypto";
import fs from "node:fs";
import { buildApp } from "./app.js";
import { config } from "./lib/config.js";
import { loadKey, SecretBox } from "./lib/crypto.js";
import { openDb } from "./lib/db.js";
import { UserRepo } from "./services/repos.js";

// A failed background job (webhook, log line, timer) must not take the panel down.
process.on("unhandledRejection", (e) => console.error("unhandled rejection:", e));

fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

const db = openDb(config.dataDir);
const box = new SecretBox(loadKey(config.dataDir, "secret.key", config.secretKeyHex));
const sessionSecret = loadKey(config.dataDir, "session.key", null).toString("hex");

const loopback = ["127.0.0.1", "localhost", "[::1]"];
const allowedHosts = [...new Set([...loopback, ...(loopback.includes(config.host) || config.host === "::1" ? [] : [config.host]), ...config.extraHosts])];
if (!loopback.includes(config.host) && config.host !== "::1" && !process.env.RCON_IN_CONTAINER) {
  console.warn(
    `\n  WARNING: listening on ${config.host}. Anyone who can reach this address can try to log in to the panel,\n` +
      `  which holds the RCON passwords of all your servers. Prefer HOST=127.0.0.1 and an SSH tunnel.\n`,
  );
}

if (!loopback.includes(config.logHost) && config.logHost !== "::1" && config.logPort) {
  console.warn(
    `\n  Log receiver listening on ${config.logHost}:${config.logPort}. Only game log ingestion is exposed there\n` +
      `  (each server has its own secret). Keep that port closed to the internet.\n`,
  );
}

// Until the first admin exists, whoever opens the panel first owns it. When it can be reached from
// elsewhere (or through a proxy), creating that account needs a code only the operator can see.
const exposed = !(loopback.includes(config.host) || config.host === "::1") || !!config.panelUrl || config.extraHosts.length > 0;
const setupCode = exposed && new UserRepo(db).count() === 0 ? crypto.randomBytes(8).toString("hex") : null;
if (setupCode) console.warn(`\n  First start. Setup code for creating the admin account:  ${setupCode}\n`);

const { app } = await buildApp({
  db,
  box,
  sessionSecret,
  port: config.port,
  pollIntervalSec: config.pollIntervalSec,
  allowedHosts,
  extraOrigins: config.devOrigins,
  panelUrl: config.panelUrl,
  trustedProxies: config.trustedProxies,
  setupCode,
  retentionDays: config.retentionDays,
  webDist: config.webDist,
  logger: true,
  logReceiver: config.logPort ? { host: config.logHost, port: config.logPort, publicAddress: config.logPublicAddress } : undefined,
  steamApiKey: config.steamApiKey,
  geoipPath: config.geoipDb,
  metricsToken: config.metricsToken,
  dataDir: config.dataDir,
});

await app.listen({ host: config.host, port: config.port });

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
