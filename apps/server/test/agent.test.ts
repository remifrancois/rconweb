import "reflect-metadata";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as x509 from "@peculiar/x509";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAgentServer, type AgentServer } from "@rcon/agent";
import { AGENT_PANEL_CN, type AgentBundle } from "@rcon/shared";
import { AgentClient, AgentError } from "../src/services/agent-client.js";
import { AgentPki } from "../src/services/agent-pki.js";

const FAKE_GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../agent/test/fixtures/fake-game.mjs");
const AGENT_ID = "lan-box-1";

let tmp: string;
let pki: AgentPki;
let otherPki: AgentPki;
let bundle: AgentBundle;
let server: AgentServer;
let port: number;
let client: AgentClient;
const clients: AgentClient[] = [];
const servers: AgentServer[] = [];

const newClient = (over: Partial<ConstructorParameters<typeof AgentClient>[0]> = {}) => {
  const c = new AgentClient({ url: `https://127.0.0.1:${port}`, agentId: AGENT_ID, credentials: pki.clientCredentials(), timeoutMs: 10_000, ...over });
  clients.push(c);
  return c;
};

async function rejection(p: Promise<unknown>): Promise<AgentError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AgentError) return e;
    throw e;
  }
  throw new Error("expected the request to be rejected");
}

/** A client certificate signed by the panel CA but with another CN. */
async function intruderCredentials(dataDir: string): Promise<{ ca: string; cert: string; key: string }> {
  const raw: { caCert: string; caKey: string } = JSON.parse(fs.readFileSync(path.join(dataDir, "agent-pki.json"), "utf8"));
  const subtle = globalThis.crypto.subtle;
  const alg = { name: "ECDSA", namedCurve: "P-256" };
  const caKey = await subtle.importKey("pkcs8", x509.PemConverter.decodeFirst(raw.caKey), alg, false, ["sign"]);
  const caCert = new x509.X509Certificate(raw.caCert);
  const keys = await subtle.generateKey(alg, true, ["sign", "verify"]);
  const cert = await x509.X509CertificateGenerator.create({
    subject: [{ CN: ["intruder"] }],
    issuer: caCert.subjectName,
    notBefore: new Date(Date.now() - 60_000),
    notAfter: new Date(Date.now() + 86_400_000),
    signingAlgorithm: { name: "ECDSA", hash: "SHA-256" },
    publicKey: keys.publicKey,
    signingKey: caKey,
    extensions: [new x509.BasicConstraintsExtension(false), new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.clientAuth])],
  });
  const key = x509.PemConverter.encode(await subtle.exportKey("pkcs8", keys.privateKey), "PRIVATE KEY");
  return { ca: raw.caCert, cert: cert.toString("pem"), key };
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rcon-agent-it-")));
  pki = await AgentPki.load(path.join(tmp, "panel"));
  otherPki = await AgentPki.load(path.join(tmp, "other-panel"));
  bundle = await pki.issueAgentBundle(AGENT_ID, "LAN box", ["127.0.0.1"]);
  process.env.RCON_AGENT_FAKE_LAUNCH = FAKE_GAME;
  delete process.env.RCON_AGENT_FAKE_STEAMCMD;
  server = createAgentServer({
    bundle,
    listenHost: "127.0.0.1",
    port: 0,
    dataDir: path.join(tmp, "agent-data"),
    instancesRoot: path.join(tmp, "servers"),
    stop: { graceMs: 300, killMs: 1000 },
  });
  servers.push(server);
  ({ port } = await server.listen());
  client = newClient();
});

afterAll(async () => {
  for (const c of clients) c.close();
  await Promise.all(servers.map((s) => s.close()));
  delete process.env.RCON_AGENT_FAKE_LAUNCH;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("AgentPki", () => {
  it("persists the CA in agent-pki.json with mode 0600 and reloads the same CA", async () => {
    const file = path.join(tmp, "panel", "agent-pki.json");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const again = await AgentPki.load(path.join(tmp, "panel"));
    expect(again.clientCredentials()).toEqual(pki.clientCredentials());
    expect(otherPki.clientCredentials().ca).not.toBe(pki.clientCredentials().ca);
  });

  it("issues a server certificate with the agent CN, SANs and serverAuth", async () => {
    expect(bundle).toMatchObject({ version: 1, agentId: AGENT_ID, name: "LAN box", caCert: pki.clientCredentials().ca });
    const cert = new x509.X509Certificate(bundle.cert);
    const ca = new x509.X509Certificate(bundle.caCert);
    expect(cert.subject).toBe(`CN=rcon-agent:${AGENT_ID}`);
    expect(await cert.verify({ publicKey: ca.publicKey })).toBe(true);
    const san = cert.getExtension(x509.SubjectAlternativeNameExtension);
    expect(san?.names.toJSON()).toEqual([{ type: "ip", value: "127.0.0.1" }]);
    expect(cert.getExtension(x509.ExtendedKeyUsageExtension)?.usages).toEqual([x509.ExtendedKeyUsage.serverAuth]);
    expect(cert.getExtension(x509.BasicConstraintsExtension)?.ca).toBe(false);
    const years = (cert.notAfter.getTime() - Date.now()) / (365.25 * 86_400_000);
    expect(years).toBeGreaterThan(4.9);
    expect(years).toBeLessThan(5.1);
    const caYears = (ca.notAfter.getTime() - Date.now()) / (365.25 * 86_400_000);
    expect(caYears).toBeGreaterThan(9.9);
    expect(ca.getExtension(x509.BasicConstraintsExtension)?.ca).toBe(true);
    const panel = new x509.X509Certificate(pki.clientCredentials().cert);
    expect(panel.subject).toBe(`CN=${AGENT_PANEL_CN}`);
    expect(panel.getExtension(x509.ExtendedKeyUsageExtension)?.usages).toEqual([x509.ExtendedKeyUsage.clientAuth]);

    const dns = new x509.X509Certificate((await pki.issueAgentBundle("box-2", "Box 2", ["gamebox.lan", "[::1]"])).cert);
    expect(dns.getExtension(x509.SubjectAlternativeNameExtension)?.names.toJSON()).toEqual([
      { type: "dns", value: "gamebox.lan" },
      { type: "ip", value: "::1" },
    ]);
  });

  it("validates agent ids and hosts", async () => {
    await expect(pki.issueAgentBundle("Bad_Id", "x", [])).rejects.toThrow(/agentId/);
    await expect(pki.issueAgentBundle("x".repeat(33), "x", [])).rejects.toThrow(/agentId/);
    await expect(pki.issueAgentBundle("ok", "x", ["bad host;rm"])).rejects.toThrow(/invalid host/);
  });
});

describe("mutual TLS", () => {
  it("info() works with the panel credentials", async () => {
    const info = await client.info();
    expect(info).toMatchObject({ agentId: AGENT_ID, platform: process.platform, instances: [] });
    expect(typeof info.version).toBe("string");
  });

  it("rejects a client certificate from another CA at the TLS layer", async () => {
    const creds = { ...otherPki.clientCredentials(), ca: pki.clientCredentials().ca };
    const err = await rejection(newClient({ credentials: creds }).info());
    expect(err.status).toBe(502);
  });

  it("rejects a client without a certificate", async () => {
    const status = await new Promise<number | string>((resolve) => {
      const req = https.request(
        { host: "127.0.0.1", port, path: "/v1/info", ca: pki.clientCredentials().ca, checkServerIdentity: () => undefined },
        (res) => resolve(res.statusCode ?? 0),
      );
      req.on("error", (e) => resolve(e.message));
      req.end();
    });
    expect(typeof status === "string" || status === 403).toBe(true);
    expect(status).not.toBe(200);
  });

  it("rejects a client certificate from the right CA with another CN", async () => {
    const err = await rejection(newClient({ credentials: await intruderCredentials(path.join(tmp, "panel")) }).info());
    // TLS accepts it (right CA); the agent's CN check answers 403.
    expect(err.status).toBe(403);
    expect(err.message).toMatch(/panel/);
  });

  it("the client rejects an agent whose CN is not the expected agent id", async () => {
    const err = await rejection(newClient({ agentId: "other-box" }).info());
    expect(err.status).toBe(502);
    expect(err.message).toMatch(/does not match/);
  });

  it("the client rejects an agent certificate from another CA", async () => {
    const rogueBundle = await otherPki.issueAgentBundle(AGENT_ID, "rogue", ["127.0.0.1"]);
    const rogue = createAgentServer({
      bundle: rogueBundle,
      listenHost: "127.0.0.1",
      port: 0,
      dataDir: path.join(tmp, "rogue-data"),
      instancesRoot: path.join(tmp, "rogue-servers"),
    });
    servers.push(rogue);
    const { port: roguePort } = await rogue.listen();
    const err = await rejection(newClient({ url: `https://127.0.0.1:${roguePort}` }).info());
    expect(err.status).toBe(502);
  });

  it("accepts only the latest certificate issued to an agent", async () => {
    const current = new x509.X509Certificate(bundle.cert);
    const hex = Buffer.from(await current.getThumbprint("SHA-256")).toString("hex").toUpperCase().match(/../g)!.join(":");
    expect((await newClient({ fingerprint: hex }).info()).agentId).toBe(AGENT_ID);
    const err = await rejection(newClient({ fingerprint: hex.replace(/^../, hex.startsWith("00") ? "01" : "00") }).info());
    expect(err.status).toBe(502);
    expect(err.message).toMatch(/replaced certificate/);
  });

  it("rejects non-https agent URLs", () => {
    expect(() => new AgentClient({ url: `http://127.0.0.1:${port}`, agentId: AGENT_ID, credentials: pki.clientCredentials() })).toThrow(/https/);
  });
});

describe("instances through the client", () => {
  const cfg = {
    id: "box",
    name: "Box",
    game: "css" as const,
    port: 27015,
    map: "de_dust2",
    maxPlayers: 16,
    extraArgs: "+sv_lan 1",
    autoRestart: true,
    gslt: "ABCDEF0123456789ABCDEF0123456789",
  };

  it("put / start / console / stop round trip, GSLT write-only", async () => {
    const put = await client.putInstance(cfg);
    expect(put.gslt).toBe("***");
    expect(put.status).toMatchObject({ running: false, installed: false });
    expect(JSON.stringify(await client.instances())).not.toContain(cfg.gslt);
    expect(JSON.stringify(await client.info())).not.toContain(cfg.gslt);

    const started = await client.start("box");
    expect(started.status.running).toBe(true);
    let lines: string[] = [];
    for (let i = 0; i < 100 && !lines.some((l) => l.startsWith("fake server started")); i++) {
      await new Promise((r) => setTimeout(r, 50));
      lines = await client.console("box", 50);
    }
    const startLine = lines.find((l) => l.startsWith("fake server started"));
    expect(startLine).toBe("fake server started: -game cstrike -console -usercon -port 27015 +maxplayers 16 +map de_dust2 +sv_setsteamaccount *** +sv_lan 1");
    expect((await client.console("box")).length).toBeGreaterThan(0);

    const delErr = await rejection(client.deleteInstance("box", false));
    expect(delErr.status).toBe(409);
    const startErr = await rejection(client.start("box"));
    expect(startErr.status).toBe(409);

    const stopped = await client.stop("box");
    expect(stopped.status.running).toBe(false);
    expect(stopped.status.lastExit?.code).toBe(0);
    expect((await client.instances())[0]?.status.restarts).toBe(0);
  });

  it("validates bodies and ids", async () => {
    expect((await rejection(client.putInstance({ ...cfg, extraArgs: "+map x;reboot" }))).status).toBe(400);
    expect((await rejection(client.putInstance({ ...cfg, port: 80 }))).status).toBe(400);
    expect((await rejection(client.start("nope"))).status).toBe(404);
    expect((await rejection(client.start("../etc"))).status).toBe(400);
    expect((await rejection(client.job("00000000-0000-0000-0000-000000000000"))).status).toBe(404);
    expect((await rejection(client.install("box"))).status).toBe(409); // SteamCMD not installed
    expect(await client.jobs()).toEqual([]);
  });

  it("file write / read / list through the client, traversal rejected", async () => {
    fs.mkdirSync(path.join(tmp, "servers", "box", "cstrike", "cfg"), { recursive: true });
    await client.writeFile("box", "cfg/server.cfg", 'hostname "LAN"\n');
    expect(await client.readFile("box", "cfg/server.cfg")).toBe('hostname "LAN"\n');
    await client.writeFile("box", "motd.txt", "Welcome\n");
    expect(await client.listFiles("box", "cfg")).toEqual([{ name: "server.cfg", size: 15, dir: false }]);
    expect(await client.listFiles("box", "")).toEqual([
      { name: "cfg", size: 0, dir: true },
      { name: "motd.txt", size: 8, dir: false },
    ]);
    expect((await rejection(client.readFile("box", "../../../agent-data/instances.json"))).status).toBe(400);
    expect((await rejection(client.readFile("box", "/etc/passwd"))).status).toBe(400);
    expect((await rejection(client.writeFile("box", "addons/x.cfg", "x"))).status).toBe(403);
    expect(fs.readFileSync(path.join(tmp, "servers", "box", "cstrike", "cfg", "server.cfg"), "utf8")).toBe('hostname "LAN"\n');
  });

  it("deletes an instance and its files", async () => {
    await client.deleteInstance("box", true);
    expect(await client.instances()).toEqual([]);
    expect(fs.existsSync(path.join(tmp, "servers", "box"))).toBe(false);
  });
});
