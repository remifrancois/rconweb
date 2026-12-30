import crypto from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns/promises";
import http from "node:http";
import type { ServerConfig } from "@rcon/shared";
import { parseUdpLogPacket, stripLogPrefix } from "../games/logs.js";
import type { ServerRepo } from "./repos.js";
import type { LogSettingsRepo } from "./repos2.js";

export interface LogReceiverOptions {
  /** Interface to listen on. Loopback by default; set to a LAN address when game servers run on other machines. */
  host: string;
  port: number;
  /** Address the game servers must send logs to (what we put in logaddress_add). */
  publicAddress: string;
  servers: ServerRepo;
  settings: LogSettingsRepo;
  onLine: (serverId: number, body: string) => void;
  logger?: { warn: (msg: string) => void; info: (msg: string) => void };
}

const MAX_HTTP_BODY = 1024 * 1024;

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Receives game server logs.
 *  - CS 1.6 / CSS: UDP datagrams (logaddress_add). CSS packets carry sv_logsecret, which identifies
 *    and authenticates the server. CS 1.6 has no secret, so packets are matched on source IP and port.
 *  - CS2: HTTP POST (logaddress_add_http) to /log/<serverId>/<secret>.
 * Anything that doesn't match an enabled server is dropped.
 */
export class LogReceiver {
  private udp: dgram.Socket | null = null;
  private httpServer: http.Server | null = null;
  private resolved = new Map<string, { ips: string[]; at: number }>();

  constructor(private readonly o: LogReceiverOptions) {}

  get address(): { udp: string; http: string; publicAddress: string } {
    return { udp: `${this.o.host}:${this.o.port}`, http: `http://${this.o.host}:${this.o.port}/log/…`, publicAddress: `${this.o.publicAddress}:${this.o.port}` };
  }

  async start(): Promise<void> {
    const family = this.o.host.includes(":") ? "udp6" : "udp4";
    this.udp = dgram.createSocket(family);
    this.udp.on("message", (msg, rinfo) => void this.onUdp(msg, rinfo).catch((e: Error) => this.o.logger?.warn(`log line: ${e.message}`)));
    this.udp.on("error", (e) => this.o.logger?.warn(`log receiver UDP error: ${e.message}`));
    await new Promise<void>((resolve, reject) => {
      this.udp!.once("error", reject);
      this.udp!.bind(this.o.port, this.o.host, () => resolve());
    });

    this.httpServer = http.createServer((req, res) => this.onHttp(req, res));
    this.httpServer.requestTimeout = 10_000;
    this.httpServer.headersTimeout = 5_000;
    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once("error", reject);
      this.httpServer!.listen(this.o.port, this.o.host, () => resolve());
    });
    this.o.logger?.info(`log receiver listening on ${this.o.host}:${this.o.port} (UDP + HTTP)`);
  }

  async stop(): Promise<void> {
    this.udp?.close();
    await new Promise<void>((r) => (this.httpServer ? this.httpServer.close(() => r()) : r()));
  }

  /** RCON commands that point a server's logs at this receiver. */
  enableCommands(server: ServerConfig, secret: string): string[] {
    const a = this.o.publicAddress;
    const p = this.o.port;
    switch (server.game) {
      case "cs16":
        return ["log on", "mp_logmessages 1", `logaddress_del ${a} ${p}`, `logaddress_add ${a} ${p}`];
      case "css":
        return ["log on", `sv_logsecret ${secret}`, `logaddress_del ${a}:${p}`, `logaddress_add ${a}:${p}`];
      case "cs2":
        return ["log on", "logaddress_delall_http", `logaddress_add_http "http://${a}:${p}/log/${server.id}/${secret}"`];
      default:
        return []; // Only the Counter-Strike games have log automation.
    }
  }

  disableCommands(server: ServerConfig): string[] {
    const a = this.o.publicAddress;
    const p = this.o.port;
    switch (server.game) {
      case "cs16":
        return [`logaddress_del ${a} ${p}`];
      case "css":
        return [`logaddress_del ${a}:${p}`, "sv_logsecret 0"];
      case "cs2":
        return ["logaddress_delall_http"];
      default:
        return [];
    }
  }

  private async onUdp(msg: Buffer, rinfo: dgram.RemoteInfo): Promise<void> {
    if (msg.length > 8192) return;
    const pkt = parseUdpLogPacket(msg);
    if (!pkt) return;
    const enabled = this.o.settings.enabledServers();
    let serverId: number | null = null;
    if (pkt.secret) {
      serverId = enabled.find((s) => safeEqual(s.secret, pkt.secret!))?.id ?? null;
    } else {
      // No secret (CS 1.6): accept only from the IP of an enabled CS 1.6 server, preferring the same port.
      const candidates: ServerConfig[] = [];
      for (const e of enabled) {
        const s = this.o.servers.get(e.id);
        if (s?.game === "cs16" && (await this.ips(s.host)).includes(rinfo.address.replace(/^::ffff:/, ""))) candidates.push(s);
      }
      serverId = (candidates.find((s) => s.port === rinfo.port) ?? (candidates.length === 1 ? candidates[0] : undefined))?.id ?? null;
    }
    if (serverId !== null) this.o.onLine(serverId, pkt.body);
  }

  private async ips(host: string): Promise<string[]> {
    const cached = this.resolved.get(host);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.ips;
    let ips: string[];
    try {
      ips = (await dns.lookup(host, { all: true })).map((r) => r.address);
    } catch {
      ips = [];
    }
    if (host === "localhost" || host === "127.0.0.1") ips.push("127.0.0.1");
    this.resolved.set(host, { ips, at: Date.now() });
    return ips;
  }

  private onHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const deny = () => {
      res.writeHead(404).end();
      req.resume();
    };
    const m = /^\/log\/(\d+)\/(\d+)$/.exec(req.url ?? "");
    if (req.method !== "POST" || !m) return deny();
    const serverId = Number(m[1]);
    const settings = this.o.settings.get(serverId);
    if (!settings?.enabled || !safeEqual(settings.secret, m[2]!)) return deny();

    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_HTTP_BODY) {
        res.writeHead(413).end();
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (res.writableEnded) return;
      const text = Buffer.concat(chunks).toString("utf8");
      for (const raw of text.split(/\r?\n/)) {
        const body = stripLogPrefix(raw);
        try {
          if (body) this.o.onLine(serverId, body);
        } catch (e) {
          this.o.logger?.warn(`log line: ${(e as Error).message}`);
        }
      }
      res.writeHead(200).end();
    });
  }
}
