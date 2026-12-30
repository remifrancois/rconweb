/**
 * Quake III Arena out-of-band protocol (UDP). Used for the status query and for RCON.
 *
 *   -> FF FF FF FF "getstatus"
 *   <- FF FF FF FF "statusResponse\n\key\value\key\value...\n<score> <ping> \"<name>\"\n..."
 *
 *   -> FF FF FF FF "rcon <password> <command>"
 *   <- FF FF FF FF "print\n<text>"      (one or more datagrams, no end marker)
 *
 * Quake Live answers getstatus too, but its RCON is ZeroMQ and is not spoken here.
 */
import dgram from "node:dgram";
import type { A2SInfo, A2SPlayer } from "@rcon/shared";
import { MAX_OUTPUT, type RconClient } from "./types.js";

const OOB = Buffer.from([0xff, 0xff, 0xff, 0xff]);

/**
 * UTF-8, never latin1: Node keeps only the low byte of each character in latin1, which turns
 * harmless letters into quotes, semicolons and newlines after the text was checked.
 */
export const q3Packet = (text: string): Buffer => Buffer.concat([OOB, Buffer.from(text, "utf8")]);

/** Strips the 4-byte OOB header, or returns null when the datagram is not out-of-band. */
export function oobText(msg: Buffer): string | null {
  if (msg.length < 4 || msg.readInt32LE(0) !== -1) return null;
  return msg.toString("utf8", 4);
}

/** Removes ^0-^9 / ^a-^z colour escapes from a Quake name or hostname. */
export const stripQ3Colors = (s: string): string => s.replace(/\^[0-9A-Za-z]/g, "");

export interface Q3StatusResponse {
  vars: Record<string, string>;
  players: { score: number; ping: number; name: string }[];
}

/** Parses the text of a statusResponse datagram (after the OOB header). */
export function parseStatusResponse(text: string): Q3StatusResponse {
  const lines = text.split("\n");
  if (!/^statusResponse/.test(lines[0] ?? "")) throw new Error("Unexpected reply to getstatus");
  const vars: Record<string, string> = {};
  const parts = (lines[1] ?? "").split("\\");
  // The info string starts with a backslash, so parts[0] is empty.
  for (let i = 1; i + 1 < parts.length; i += 2) vars[parts[i]!.toLowerCase()] = parts[i + 1]!;
  const players: Q3StatusResponse["players"] = [];
  for (const line of lines.slice(2)) {
    const m = /^(-?\d+)\s+(-?\d+)\s+"(.*)"\s*$/.exec(line.trim());
    if (m) players.push({ score: Number(m[1]), ping: Number(m[2]), name: m[3]! });
  }
  return { vars, players };
}

export function q3ToInfo(r: Q3StatusResponse, defaults: { game: string }): A2SInfo {
  const v = r.vars;
  return {
    name: stripQ3Colors(v.sv_hostname ?? v.hostname ?? ""),
    map: v.mapname ?? "",
    folder: v.gamename ?? v.game ?? "",
    game: defaults.game + (v.g_gametype ? ` (gametype ${v.g_gametype})` : ""),
    players: r.players.length,
    maxPlayers: Number(v.sv_maxclients ?? 0) || 0,
    bots: 0,
    serverType: "d",
    environment: "",
    visibility: v.g_needpass === "1" || v.needpass === "1" ? "private" : "public",
    vac: false,
    version: v.version ?? v.com_protocol ?? v.protocol ?? "",
  };
}

export interface Q3QueryResult {
  info: A2SInfo;
  ping: number;
  players: A2SPlayer[];
}

/** getstatus: status, map and players in one datagram. */
export async function queryQ3(target: { host: string; port: number; game: string; timeoutMs?: number }): Promise<Q3QueryResult> {
  const sock = dgram.createSocket(target.host.includes(":") ? "udp6" : "udp4");
  try {
    return await new Promise<Q3QueryResult>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Quake status query timed out")), target.timeoutMs ?? 2500);
      const sentAt = performance.now();
      sock.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      sock.on("message", (msg) => {
        const text = oobText(msg);
        if (!text?.startsWith("statusResponse")) return;
        clearTimeout(timer);
        try {
          const r = parseStatusResponse(text);
          resolve({
            info: q3ToInfo(r, { game: target.game }),
            ping: Math.round(performance.now() - sentAt),
            players: r.players.map((p) => ({ name: stripQ3Colors(p.name), score: p.score, duration: 0, ping: p.ping })),
          });
        } catch (e) {
          reject(e as Error);
        }
      });
      sock.send(q3Packet("getstatus"), target.port, target.host, (err) => {
        if (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  } finally {
    sock.close();
  }
}

export interface Q3RconOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** Stop reading this long after the last datagram. */
  quietMs?: number;
}

/**
 * Quake III RCON. Stateless: every command is one datagram out and one or more `print` datagrams back,
 * so there is nothing to keep open and a wrong password cannot leave a half-open session.
 */
export class Q3RconClient implements RconClient {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly timeoutMs: number;
  private readonly quietMs: number;

  constructor(private readonly opts: Q3RconOptions) {
    if (/[\n\r\u0000-\u001f]/.test(opts.password)) throw new Error("RCON password may not contain control characters");
    this.timeoutMs = opts.timeoutMs ?? 4000;
    this.quietMs = opts.quietMs ?? 300;
  }

  get connected(): boolean {
    return true;
  }

  async connect(): Promise<void> {
    /* UDP: nothing to open. */
  }

  exec(command: string): Promise<string> {
    if (/[\n\r]/.test(command)) return Promise.reject(new Error("Command may not contain newlines"));
    const run = () => this.execOnce(command);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private execOnce(command: string): Promise<string> {
    const { host, port, password } = this.opts;
    const sock = dgram.createSocket(host.includes(":") ? "udp6" : "udp4");
    return new Promise<string>((resolve, reject) => {
      const chunks: string[] = [];
      let size = 0;
      let quiet: NodeJS.Timeout | undefined;
      const done = (err: Error | null, out?: string) => {
        clearTimeout(timer);
        if (quiet) clearTimeout(quiet);
        sock.close();
        if (err) reject(err);
        else resolve(out ?? "");
      };
      const timer = setTimeout(() => {
        if (chunks.length) done(null, finish(chunks));
        else done(new Error("RCON timed out (no reply from the server)"));
      }, this.timeoutMs);
      const finish = (list: string[]): string => list.join("");
      sock.on("error", (e) => done(e));
      sock.on("message", (msg) => {
        const text = oobText(msg);
        if (text === null || !text.startsWith("print")) return;
        chunks.push(text.replace(/^print\n?/, ""));
        size += text.length;
        if (size > MAX_OUTPUT) return done(null, finish(chunks));
        if (quiet) clearTimeout(quiet);
        quiet = setTimeout(() => {
          const out = finish(chunks);
          if (/bad rcon_?password/i.test(out)) done(new Error("RCON authentication failed: bad password"));
          else if (/no rconpassword set/i.test(out)) done(new Error("RCON is disabled on this server (rconpassword is not set)"));
          else done(null, out);
        }, this.quietMs);
      });
      sock.send(q3Packet(`rcon ${password} ${command}`), port, host, (err) => {
        if (err) done(err);
      });
    });
  }

  close(): void {
    /* nothing to close */
  }
}
