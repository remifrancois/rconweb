import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createAgentServer, type AgentServer } from "@rcon/agent";
import type { AgentBundle } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { setRconPassword } from "../src/routes/agents.js";

const FAKE_GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../agent/test/fixtures/fake-game.mjs");
const HOST = "127.0.0.1:8742";
let app: FastifyInstance;
let agent: AgentServer;
let tmp: string;
let cookie = "";

const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
  app.inject({
    method,
    url,
    headers: { host: HOST, origin: `http://${HOST}`, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rcon-agent-routes-"));
  process.env.RCON_AGENT_FAKE_LAUNCH = FAKE_GAME;
  ({ app } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    dataDir: path.join(tmp, "panel"),
  }));
  await app.ready();
  cookie = String((await req("POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" })).headers["set-cookie"]).split(";")[0]!;
});

afterAll(async () => {
  await agent?.close();
  await app.close();
  delete process.env.RCON_AGENT_FAKE_LAUNCH;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("server manager routes", () => {
  it("enrolls an agent, manages an instance and adds it to the panel", async () => {
    const created = await req("POST", "/api/agents", { id: "lan-box", name: "LAN box", url: "https://127.0.0.1:1" });
    expect(created.statusCode).toBe(201);
    const bundle = created.json().bundle as AgentBundle;
    expect(bundle.key).toContain("PRIVATE KEY");
    expect((await req("GET", "/api/agents")).body).not.toContain("PRIVATE KEY");

    agent = createAgentServer({ bundle, listenHost: "127.0.0.1", port: 0, dataDir: path.join(tmp, "agent"), instancesRoot: path.join(tmp, "servers") });
    const { port } = await agent.listen();
    await req("PUT", "/api/agents/lan-box", { name: "LAN box", url: `https://127.0.0.1:${port}` });

    const list = (await req("GET", "/api/agents")).json();
    expect(list[0]).toMatchObject({ agent: { id: "lan-box" }, error: null, info: { agentId: "lan-box" } });

    const inst = await req("PUT", "/api/agents/lan-box/instances/cs2-main", { name: "CS2 main", game: "cs2", port: 27015, map: "de_dust2", maxPlayers: 10, gslt: "SECRET" });
    expect(inst.statusCode).toBe(200);
    expect(inst.json().gslt).toBe("***");
    expect((await req("PUT", "/api/agents/lan-box/instances/bad", { name: "x", game: "cs2", port: 27016, map: "de_dust2", maxPlayers: 10, extraArgs: "; rm -rf /" })).statusCode).toBe(400);

    expect((await req("POST", "/api/agents/lan-box/instances/cs2-main/link", {})).statusCode).toBe(409); // not installed yet
    // Simulate a finished SteamCMD install.
    fs.mkdirSync(path.join(tmp, "servers", "cs2-main", "game", "csgo", "cfg"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "servers", "cs2-main", "game", "bin", "linuxsteamrt64"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "servers", "cs2-main", "game", "bin", "linuxsteamrt64", "cs2"), "");
    const linked = await req("POST", "/api/agents/lan-box/instances/cs2-main/link", { group: "LAN" });
    expect(linked.statusCode).toBe(201);
    expect(linked.json().server).toMatchObject({ name: "CS2 main", game: "cs2", host: "127.0.0.1", port: 27015, hasPassword: true });
    const cfg = (await req("GET", "/api/agents/lan-box/instances/cs2-main/file?path=cfg/server.cfg")).json();
    expect(cfg.content).toMatch(/^rcon_password "[A-Za-z0-9_-]{24}"$/m);

    const started = await req("POST", "/api/agents/lan-box/instances/cs2-main/start", {});
    expect(started.json().status.running).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect((await req("GET", "/api/agents/lan-box/instances/cs2-main/console")).json().lines.length).toBeGreaterThan(0);
    const stopped = await req("POST", "/api/agents/lan-box/instances/cs2-main/stop", {});
    expect(stopped.json().status.running).toBe(false);

    expect((await req("GET", "/api/agents/lan-box/instances/cs2-main/file?path=../../../etc/passwd")).statusCode).toBe(400);
  });

  it("replaces an existing rcon_password line", () => {
    expect(setRconPassword('hostname "x"\nrcon_password "old"\nsv_lan 1\n', "new")).toBe('hostname "x"\nrcon_password "new"\nsv_lan 1\n');
    expect(setRconPassword('hostname "x"', "new")).toBe('hostname "x"\nrcon_password "new"\n');
  });
});
