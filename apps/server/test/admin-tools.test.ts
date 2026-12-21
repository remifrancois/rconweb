import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { QUICK_CVARS, parseCvarValues, parsePluginList, validateCvarValue } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { pluginCommand } from "../src/routes/admin-tools.js";
import { fakeSourceServer } from "./fakes.js";

describe("cvar helpers", () => {
  it("reads values from the three engines' output", () => {
    expect(parseCvarValues('"mp_startmoney" is "800"\n"sv_gravity" is "800"')).toEqual({ mp_startmoney: "800", sv_gravity: "800" });
    expect(parseCvarValues('"mp_roundtime" = "1.75" ( def. "5" ) min. 1.000000 max. 9.000000 game notify replicated')).toEqual({ mp_roundtime: "1.75" });
    expect(parseCvarValues("mp_friendlyfire = true\nsv_gravity = 800")).toEqual({ mp_friendlyfire: "true", sv_gravity: "800" });
  });

  it("validates ranges and types", () => {
    const money = QUICK_CVARS.find((c) => c.name === "mp_startmoney")!;
    const ff = QUICK_CVARS.find((c) => c.name === "mp_friendlyfire")!;
    expect(validateCvarValue(money, 16000)).toBe("16000");
    expect(() => validateCvarValue(money, 1.5)).toThrow();
    expect(() => validateCvarValue(money, 99999)).toThrow();
    expect(() => validateCvarValue(money, "800; quit")).toThrow();
    expect(validateCvarValue(ff, true)).toBe("1");
    expect(() => validateCvarValue(ff, 2)).toThrow();
  });
});

describe("Metamod / AMX Mod X", () => {
  it("parses meta list for Metamod:Source and Metamod-R", () => {
    expect(parsePluginList("Listing 2 plugins:\n  [01] SourceMod (1.12.0.7110) by AlliedModders LLC\n  [02] CounterStrikeSharp (1.0.305) by Roflmuffin\n", "meta")).toEqual([
      { index: 1, name: "SourceMod", version: "1.12.0.7110", author: "AlliedModders LLC", file: "", status: "running" },
      { index: 2, name: "CounterStrikeSharp", version: "1.0.305", author: "Roflmuffin", file: "", status: "running" },
    ]);
    const r = parsePluginList(
      "Currently loaded plugins:\n      description      stat pend  file              vers      src  load  unload\n [ 1] AMX Mod X        RUN   -    amxmodx_mm_i386.so  v1.10.0  ini  Start ANY\n [ 2] Reunion          PAU   -    reunion_mm_i386.so  v0.2.0  ini  Start Never\n",
      "meta",
    );
    expect(r).toEqual([
      { index: 1, name: "AMX Mod X", version: "v1.10.0", author: "", file: "amxmodx_mm_i386.so", status: "running" },
      { index: 2, name: "Reunion", version: "v0.2.0", author: "", file: "reunion_mm_i386.so", status: "paused" },
    ]);
  });

  it("parses amxx plugins", () => {
    const out = "Currently loaded plugins:\n       name                    version     author            file             status\n [  1] Admin Base              1.10.0.5467  AMXX Dev Team     admin.amxx       running\n [  2] Anti Flood              1.10.0.5467  AMXX Dev Team     antiflood.amxx   paused\n2 plugins, 1 running\n";
    expect(parsePluginList(out, "amxx")).toEqual([
      { index: 1, name: "Admin Base", version: "1.10.0.5467", author: "AMXX Dev Team", file: "admin.amxx", status: "running" },
      { index: 2, name: "Anti Flood", version: "1.10.0.5467", author: "AMXX Dev Team", file: "antiflood.amxx", status: "paused" },
    ]);
  });

  it("only builds whitelisted commands with validated targets", () => {
    expect(pluginCommand("meta", "pause", "2")).toEqual({ command: "meta pause 2", adminOnly: false });
    expect(pluginCommand("meta", "unload", "2").adminOnly).toBe(true);
    expect(pluginCommand("amxx", "pause", "antiflood.amxx").command).toBe("amxx pause antiflood.amxx");
    expect(pluginCommand("amxx", "say", undefined, { text: 'gg "wp"; quit', color: "red", position: "center" }).command).toBe(`amx_csay red "gg 'wp', quit"`);
    expect(() => pluginCommand("meta", "pause", "1; quit")).toThrow();
    expect(() => pluginCommand("amxx", "pause", "../../etc/passwd")).toThrow();
    expect(() => pluginCommand("meta", "rcon_password", "x")).toThrow(/Unknown action/);
  });
});

describe("routes", () => {
  const HOST = "127.0.0.1:8742";
  let app: FastifyInstance;
  let fake: Awaited<ReturnType<typeof fakeSourceServer>>;
  let cookie = "";
  let id = 0;
  const req = (method: "GET" | "POST", url: string, body?: unknown) =>
    app.inject({ method, url, headers: { host: HOST, origin: `http://${HOST}`, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, payload: body === undefined ? undefined : JSON.stringify(body) });

  beforeAll(async () => {
    fake = await fakeSourceServer({
      password: "pw",
      responses: { "meta list": "Listing 1 plugin:\n  [01] SourceMod (1.12) by AlliedModders LLC\n" },
      onCommand: (c) => (c.startsWith("mp_startmoney;") ? '"mp_startmoney" = "800"\n"sv_gravity" = "600"\n' : c === "meta list" ? undefined : ""),
    });
    ({ app } = await buildApp({ db: openMemoryDb(), box: new SecretBox(crypto.randomBytes(32)), sessionSecret: crypto.randomBytes(32).toString("hex"), port: 8742, pollIntervalSec: 60, allowedHosts: ["127.0.0.1"], extraOrigins: [], startPoller: false }));
    await app.ready();
    cookie = String((await req("POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" })).headers["set-cookie"]).split(";")[0]!;
    id = (await req("POST", "/api/servers", { name: "CSS", game: "css", host: "127.0.0.1", port: fake.port, rconPassword: "pw", adminPlugin: "sourcemod" })).json().id;
  });
  afterAll(async () => {
    await app.close();
    await fake.close();
  });

  it("reads and sets quick settings", async () => {
    expect((await req("GET", `/api/servers/${id}/cvars`)).json().values).toMatchObject({ mp_startmoney: "800", sv_gravity: "600" });
    expect((await req("POST", `/api/servers/${id}/cvar`, { name: "sv_gravity", value: 400 })).json()).toMatchObject({ ok: true, value: "400" });
    expect(fake.commands).toContain("sv_gravity 400");
    expect((await req("POST", `/api/servers/${id}/cvar`, { name: "rcon_password", value: "x" })).statusCode).toBe(400);
    expect((await req("POST", `/api/servers/${id}/cvar`, { name: "sv_gravity", value: 99999 })).statusCode).toBe(400);
  });

  it("lists Metamod plugins and refuses AMX on a CSS server", async () => {
    expect((await req("GET", `/api/servers/${id}/plugins/meta`)).json().rows).toEqual([expect.objectContaining({ index: 1, name: "SourceMod" })]);
    expect((await req("GET", `/api/servers/${id}/plugins/amxx`)).statusCode).toBe(400);
  });
});
