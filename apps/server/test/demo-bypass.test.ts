import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { assertDemoBypassAllowed } from "../src/lib/loopback.js";

const HOST = "127.0.0.1:8742";
let app: FastifyInstance | undefined;

async function make(demoBypass: boolean) {
  ({ app } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    demoBypass,
  }));
  await app.ready();
  return app;
}
const post = (a: FastifyInstance, url: string, body: unknown) =>
  a.inject({ method: "POST", url, headers: { host: HOST, origin: `http://${HOST}`, "content-type": "application/json" }, payload: JSON.stringify(body) });

afterEach(() => app?.close());

describe("DEMO_BYPASS", () => {
  it("is off by default: setup still required and the demo route does not exist", async () => {
    const a = await make(false);
    const state = await a.inject({ method: "GET", url: "/api/auth/state", headers: { host: HOST } });
    expect(state.json()).toMatchObject({ setupRequired: true });
    expect(state.json().demo).toBeUndefined();
    expect((await post(a, "/api/auth/demo", {})).statusCode).toBe(404);
  });

  it("skips setup and signs in as the seeded admin 'demo' only", async () => {
    const a = await make(true);
    const state = await a.inject({ method: "GET", url: "/api/auth/state", headers: { host: HOST } });
    expect(state.json()).toMatchObject({ setupRequired: false, demo: [{ username: "demo", role: "admin" }] });
    const res = await post(a, "/api/auth/demo", {});
    expect(res.json().user).toMatchObject({ username: "demo", role: "admin" });
    expect((await post(a, "/api/auth/demo", { username: "root" })).statusCode).toBe(400);
  });

  it("does not let anyone sign in as 'demo' with a guessed password", async () => {
    const a = await make(true);
    expect((await post(a, "/api/auth/login", { username: "demo", password: "demo" })).statusCode).toBe(401);
  });
});

describe("assertDemoBypassAllowed", () => {
  it("accepts loopback hosts and refuses everything else", () => {
    for (const h of ["127.0.0.1", "localhost", "::1", "[::1]"]) expect(() => assertDemoBypassAllowed(true, h)).not.toThrow();
    for (const h of ["0.0.0.0", "192.168.1.10", "example.com"]) expect(() => assertDemoBypassAllowed(true, h)).toThrow(/loopback/);
  });
  it("does nothing when the flag is off", () => {
    expect(() => assertDemoBypassAllowed(false, "0.0.0.0")).not.toThrow();
  });
});
