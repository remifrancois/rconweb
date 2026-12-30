import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../src/lib/db.js";
import { SecretBox } from "../src/lib/crypto.js";
import { redactPasswords } from "../src/lib/redact.js";
import { pruneHistory } from "../src/lib/retention.js";
import { GoldSrcRconClient } from "../src/protocols/goldsrc-rcon.js";
import { AgentPki } from "../src/services/agent-pki.js";
import { ChatRepo, MatchRepo, PresetRepo } from "../src/services/repos2.js";
import { LiveTracker } from "../src/services/live.js";
import { MatchManager } from "../src/services/match.js";
import { fakeUdpServer } from "./fakes.js";

describe("hardening", () => {
  it("blanks passwords typed into command lines", () => {
    const out = redactPasswords({ commands: 'say hi; sv_password "lan 2026"\nrcon_password abc', password: "x" });
    expect(out).toEqual({ commands: "say hi; sv_password ***\nrcon_password ***", password: "" });
  });

  it("speaks UTF-8 with CS 1.6", async () => {
    const server = await fakeUdpServer({ password: "pw", responses: { status: "Rémi — Zoë" } });
    const client = new GoldSrcRconClient({ host: "127.0.0.1", port: server.port, password: "pw" });
    expect(await client.exec("status")).toContain("Rémi — Zoë");
    client.close();
    await server.close();
  });

  it("prunes only old history", () => {
    const db = openMemoryDb();
    const chat = new ChatRepo(db);
    for (const ts of ["2020-01-01T00:00:00.000Z", new Date().toISOString()]) chat.add({ serverId: 1, ts, name: "a", steamId: null, team: null, teamOnly: false, message: ts });
    pruneHistory(db, 30);
    expect(db.prepare("SELECT COUNT(*) AS n FROM chat_messages").get()).toEqual({ n: 1 });
  });

  it("keeps team rosters across a restart, so a halftime swap is still recognised", async () => {
    const db = openMemoryDb();
    db.prepare("INSERT INTO servers (id, name, game, host, port) VALUES (1, 'T', 'css', '127.0.0.1', 27015)").run();
    const server = { id: 1, name: "T", game: "css" as const, host: "127.0.0.1", port: 27015, rconPort: null, rconUser: "", adminPlugin: "none" as const, group: "", notes: "", hasPassword: true, createdAt: "" };
    const manager = () => {
      const live = new LiveTracker(new ChatRepo(db), () => undefined);
      const mgr = new MatchManager({
        getServer: () => server,
        exec: async (_s, cmds) => cmds.map((command) => ({ serverId: 1, ok: true, command, output: "", durationMs: 0 })),
        script: async () => [],
        currentMap: async () => "de_dust2",
        live,
        repo: new MatchRepo(db),
        presets: new PresetRepo(db),
        emit: () => undefined,
        sleep: async () => undefined,
      });
      const event = async (body: string) => {
        live.ingest(1, body);
        await new Promise((r) => setTimeout(r, 5));
      };
      return { mgr, event };
    };
    const before = manager();
    await before.mgr.start(server, { presetId: "5v5", map: null, team1: "A", team2: "B", readyNeeded: 2, knife: false });
    await before.event('"a<2><[U:1:2]><CT>" say "!ready"');
    await before.event('"b<3><[U:1:3]><TERRORIST>" say "!ready"');
    before.mgr.stop();

    const after = manager();
    after.mgr.restore();
    // Team A now plays T and wins a round.
    await after.event('"a<2><[U:1:2]><TERRORIST>" say "hi"');
    await after.event('"b<3><[U:1:3]><CT>" say "hi"');
    await after.event('Team "TERRORIST" triggered "Terrorists_Win" (CT "0") (T "1")');
    expect(after.mgr.get(1)).toMatchObject({ score1: 1, score2: 0 });
    after.mgr.stop();
  });

  it("encrypts the agent CA keys at rest, converting an older plain file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pki-"));
    const file = path.join(dir, "agent-pki.json");
    const before = (await AgentPki.load(dir)).clientCredentials();
    expect(fs.readFileSync(file, "utf8")).toContain("PRIVATE KEY");
    const box = new SecretBox(crypto.randomBytes(32));
    expect((await AgentPki.load(dir, box)).clientCredentials()).toEqual(before);
    expect(fs.readFileSync(file, "utf8")).not.toContain("PRIVATE KEY");
    expect((await AgentPki.load(dir, box)).clientCredentials()).toEqual(before);
    fs.rmSync(dir, { recursive: true });
  });
});
