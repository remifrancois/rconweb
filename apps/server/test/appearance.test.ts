import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { PRESET_THEMES, type Appearance, type Theme } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";

let app: FastifyInstance;
const db = openMemoryDb();
let admin = "";
let viewer = "";
const call = (cookie: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: object) =>
  app.inject({ method, url, headers: { host: "127.0.0.1:8742", cookie, ...(body ? { "content-type": "application/json" } : {}) }, payload: body });
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;

beforeAll(async () => {
  ({ app } = await buildApp({
    db, box: new SecretBox(crypto.randomBytes(32)), sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742, pollIntervalSec: 60, allowedHosts: ["127.0.0.1"], extraOrigins: [], startPoller: false,
  }));
  await app.ready();
  admin = cookieOf(await call("", "POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" }));
  await call(admin, "POST", "/api/users", { username: "view", password: "first-secret-7", role: "viewer" });
  viewer = cookieOf(await call("", "POST", "/api/auth/login", { username: "view", password: "first-secret-7" }));
});
afterAll(() => app.close());

const { id: _, ...input } = { ...PRESET_THEMES[1]!, name: "Club colours" };

describe("shared themes", () => {
  it("starts with the original look, also for the sign-in page", async () => {
    for (const cookie of ["", viewer, admin]) expect((await call(cookie, "GET", "/api/appearance")).json()).toEqual({ defaultId: "graphite", themes: [] });
  });

  it("saves a theme for everyone and makes it the default", async () => {
    const created = await call(admin, "POST", "/api/appearance/themes", input);
    expect(created.statusCode).toBe(201);
    const theme = created.json() as Theme;
    // Not the default yet: people who are not signed in don't see it.
    expect((await call("", "GET", "/api/appearance")).json().themes).toEqual([]);
    expect((await call(viewer, "GET", "/api/appearance")).json().themes).toEqual([theme]);
    expect((await call(admin, "PUT", "/api/appearance/default", { id: theme.id })).statusCode).toBe(200);
    expect((await call("", "GET", "/api/appearance")).json()).toEqual({ defaultId: theme.id, themes: [theme] });
    expect((await call(admin, "PUT", `/api/appearance/themes/${theme.id}`, { ...input, name: "New name" })).json().name).toBe("New name");
    expect((await call(admin, "DELETE", `/api/appearance/themes/${theme.id}`)).statusCode).toBe(200);
    // The deleted theme was the default: back to the original look.
    expect((await call("", "GET", "/api/appearance")).json()).toEqual({ defaultId: "graphite", themes: [] });
  });

  it("needs the settings permission to change anything", async () => {
    for (const cookie of ["", viewer]) {
      for (const [method, url, body] of [["POST", "/api/appearance/themes", input], ["PUT", "/api/appearance/default", { id: "navy" }], ["PUT", "/api/appearance/themes/x", input], ["DELETE", "/api/appearance/themes/x", undefined]] as const) {
        expect((await call(cookie, method, url, body)).statusCode, `${method} ${url}`).toBe(cookie ? 403 : 401);
      }
    }
  });

  it("refuses anything that is not a plain colour or a known font", async () => {
    const bad = [
      { ...input, dark: { ...input.dark, background: "red" } },
      { ...input, dark: { ...input.dark, background: "#000;}body{background:url(//x)}" } },
      { ...input, light: { ...input.light, extra: "#000000" } },
      { ...input, font: "comic" },
      { ...input, font: "toString" },
      { ...input, name: "" },
      { ...input, css: "x" },
    ];
    for (const body of bad) expect((await call(admin, "POST", "/api/appearance/themes", body)).statusCode).toBe(400);
    expect((await call(admin, "PUT", "/api/appearance/default", { id: "nope" })).statusCode).toBe(404);
  });

  it("ignores a damaged row in the database", async () => {
    db.prepare("INSERT INTO themes (id, data) VALUES ('a', 'broken'), ('b', ?)").run(JSON.stringify({ ...input, dark: { background: "javascript:1" } }));
    expect(((await call(admin, "GET", "/api/appearance")).json() as Appearance).themes).toEqual([]);
  });
});
