import dgram from "node:dgram";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { openMemoryDb } from "../src/lib/db.js";
import { SecretBox } from "../src/lib/crypto.js";
import { ServerRepo } from "../src/services/repos.js";
import { LogSettingsRepo } from "../src/services/repos2.js";
import { LogReceiver } from "../src/services/log-receiver.js";
import { batchCommands } from "../src/services/hub.js";
import { dailyDue, intervalDue } from "../src/services/scheduler.js";
import { parseBanList, unbanCommands } from "../src/services/bans.js";
import { isPrivateIp } from "../src/services/enrich.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

describe("LogReceiver", () => {
  async function setup() {
    const db = openMemoryDb();
    const servers = new ServerRepo(db, new SecretBox(crypto.randomBytes(32)));
    const settings = new LogSettingsRepo(db);
    const cs2 = servers.create({ name: "cs2", game: "cs2", host: "127.0.0.1", port: 27015, adminPlugin: "none" });
    const css = servers.create({ name: "css", game: "css", host: "127.0.0.1", port: 27016, adminPlugin: "none" });
    const cs16 = servers.create({ name: "cs16", game: "cs16", host: "127.0.0.1", port: 27017, adminPlugin: "none" });
    for (const s of [cs2, css, cs16]) {
      settings.rotate(s.id);
      settings.setEnabled(s.id, true);
    }
    const lines: [number, string][] = [];
    const port = await freePort();
    const rx = new LogReceiver({ host: "127.0.0.1", port, publicAddress: "127.0.0.1", servers, settings, onLine: (id, b) => lines.push([id, b]) });
    await rx.start();
    cleanups.push(() => rx.stop());
    return { rx, port, lines, settings, cs2, css, cs16 };
  }

  const sendUdp = (port: number, text: string, fromPort?: number) =>
    new Promise<void>((resolve) => {
      const s = dgram.createSocket("udp4");
      const go = () =>
        s.send(Buffer.concat([Buffer.from([0xff, 0xff, 0xff, 0xff]), Buffer.from(text + "\n\0")]), port, "127.0.0.1", () => {
          s.close();
          resolve();
        });
      if (fromPort) s.bind(fromPort, "127.0.0.1", go);
      else go();
    });

  it("accepts CS2 HTTP logs only with the right token", async () => {
    const t = await setup();
    const secret = t.settings.get(t.cs2.id)!.secret;
    const url = `http://127.0.0.1:${t.port}/log/${t.cs2.id}`;
    const body = '12/21/2026 - 15:00:00.000 - "a<2><[U:1:1]><CT>" say "hi"\n12/21/2026 - 15:00:01.000 - World triggered "Round_Start"\n';
    expect((await fetch(`${url}/${secret}`, { method: "POST", body })).status).toBe(200);
    expect((await fetch(`${url}/123`, { method: "POST", body })).status).toBe(404);
    expect((await fetch(`${url}/${secret}`)).status).toBe(404);
    expect(t.lines).toEqual([
      [t.cs2.id, '"a<2><[U:1:1]><CT>" say "hi"'],
      [t.cs2.id, 'World triggered "Round_Start"'],
    ]);
  });

  it("routes CSS UDP logs by sv_logsecret and drops unknown secrets", async () => {
    const t = await setup();
    const secret = t.settings.get(t.css.id)!.secret;
    await sendUdp(t.port, `S${secret}L 12/21/2026 - 15:00:00: World triggered "Round_Start"`);
    await sendUdp(t.port, `S1L 12/21/2026 - 15:00:00: World triggered "Round_Start"`);
    await new Promise((r) => setTimeout(r, 100));
    expect(t.lines).toEqual([[t.css.id, 'World triggered "Round_Start"']]);
  });

  it("matches CS 1.6 logs on source address and port", async () => {
    const t = await setup();
    await sendUdp(t.port, 'log L 12/21/2026 - 15:00:00: Loading map "de_dust2"', 27017);
    await new Promise((r) => setTimeout(r, 100));
    expect(t.lines).toEqual([[t.cs16.id, 'Loading map "de_dust2"']]);
  });

  it("builds per-game logaddress commands", async () => {
    const t = await setup();
    expect(t.rx.enableCommands(t.cs16, "1")).toContain(`logaddress_add 127.0.0.1 ${t.port}`);
    expect(t.rx.enableCommands(t.css, "42")).toContain("sv_logsecret 42");
    expect(t.rx.enableCommands(t.cs2, "42")).toContain(`logaddress_add_http "http://127.0.0.1:${t.port}/log/${t.cs2.id}/42"`);
  });
});

describe("helpers", () => {
  it("batches cfg lines under the size limit", () => {
    expect(batchCommands(["a", "b", "c"], 100)).toEqual(["a; b; c"]);
    expect(batchCommands(["aaaa", "bbbb", "cccc"], 10)).toEqual(["aaaa; bbbb", "cccc"]);
  });

  it("computes schedule due times", () => {
    const now = new Date(2026, 11, 21, 20, 5);
    expect(dailyDue("20:00", null, now)).toBe(true);
    expect(dailyDue("20:00", new Date(2026, 11, 21, 20, 0, 30).toISOString(), now)).toBe(false);
    expect(dailyDue("20:00", new Date(2026, 11, 20, 20, 0).toISOString(), now)).toBe(true);
    expect(dailyDue("21:00", null, now)).toBe(false);
    expect(dailyDue("10:00", null, now)).toBe(false); // missed by hours: skipped
    expect(intervalDue(5, new Date(now.getTime() - 6 * 60_000).toISOString(), now)).toBe(true);
    expect(intervalDue(5, new Date(now.getTime() - 60_000).toISOString(), now)).toBe(false);
  });

  it("parses ban lists and builds unban commands", () => {
    expect(parseBanList("ID filter list: 2 entries\n1 [U:1:1234] : permanent\n2 STEAM_0:1:2 : 30.000 min\n", "id")).toEqual([
      { kind: "id", value: "[U:1:1234]", minutes: null },
      { kind: "id", value: "STEAM_0:1:2", minutes: 30 },
    ]);
    expect(parseBanList("IP filter list:\n1 10.0.0.5 : permanent", "ip")).toEqual([{ kind: "ip", value: "10.0.0.5", minutes: null }]);
    expect(unbanCommands("css", "none", "ip", "10.0.0.5")).toEqual(["removeip 10.0.0.5", "writeip"]);
    expect(unbanCommands("cs2", "cssharp", "id", "[U:1:1234]")).toEqual(["css_unban [U:1:1234]"]);
    expect(() => unbanCommands("css", "none", "id", "x; quit")).toThrow();
  });

  it("recognises private addresses", () => {
    expect(isPrivateIp("192.168.1.10")).toBe(true);
    expect(isPrivateIp("172.20.0.1")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
  });
});
