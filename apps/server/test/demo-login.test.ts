import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";

const HOST = "127.0.0.1:8742";
let app: FastifyInstance;

const post = (url: string, body: unknown, cookie = "") =>
  app.inject({ method: "POST", url, headers: { host: HOST, origin: `http://${HOST}`, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, payload: JSON.stringify(body) });

beforeAll(async () => {
  ({ app } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    demoAccounts: ["admin", "screen"],
  }));
  await app.ready();
  const setup = await post("/api/auth/setup", { username: "admin", password: "demo-admin-pass" });
  const cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
  await post("/api/users", { username: "screen", password: "demo-screen-pass", role: "viewer" }, cookie);
});
afterAll(() => app.close());

describe("demo mode sign-in", () => {
  it("advertises the demo accounts and signs in without a password", async () => {
    const state = await app.inject({ method: "GET", url: "/api/auth/state", headers: { host: HOST } });
    expect(state.json().demo).toEqual([
      { username: "admin", role: "admin" },
      { username: "screen", role: "viewer" },
    ]);
    const res = await post("/api/auth/demo", {});
    expect(res.json().user).toMatchObject({ username: "admin" });
    const viewer = await post("/api/auth/demo", { username: "screen" });
    const cookie = String(viewer.headers["set-cookie"]).split(";")[0]!;
    const me = await app.inject({ method: "GET", url: "/api/auth/state", headers: { host: HOST, cookie } });
    expect(me.json().user).toMatchObject({ username: "screen", role: "viewer" });
  });

  it("only allows the listed accounts and keeps the cross-origin check", async () => {
    expect((await post("/api/auth/demo", { username: "root" })).statusCode).toBe(400);
    const evil = await app.inject({ method: "POST", url: "/api/auth/demo", headers: { host: HOST, origin: "https://evil.example", "content-type": "application/json" }, payload: "{}" });
    expect(evil.statusCode).toBe(403);
  });
});
