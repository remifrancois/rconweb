import { createHash } from "node:crypto";
import dgram from "node:dgram";

export interface FakeUdp {
  port: number;
  /** Raw datagrams received. */
  received: Buffer[];
  close: () => Promise<void>;
}

/** A UDP server on 127.0.0.1 with an ephemeral port. */
export async function fakeUdp(onMessage: (msg: Buffer, reply: (b: Buffer) => void) => void): Promise<FakeUdp> {
  const sock = dgram.createSocket("udp4");
  const received: Buffer[] = [];
  sock.on("message", (msg, from) => {
    received.push(msg);
    onMessage(msg, (b) => sock.send(b, from.port, from.address));
  });
  await new Promise<void>((r) => sock.bind(0, "127.0.0.1", r));
  return { port: sock.address().port, received, close: () => new Promise<void>((r) => sock.close(() => r())) };
}

export interface FakeQwPlayer {
  id: number;
  /** One character per byte. */
  name: string;
  frags: number;
  ping: number;
  ip: string;
  spectator?: boolean;
}

export interface FakeQwOptions {
  software?: "mvdsv" | "qwsv";
  password?: string;
  hostname?: string;
  players?: FakeQwPlayer[];
  /** Fixed answers by command. */
  responses?: Record<string, string>;
  /** Longest text in one datagram. */
  chunk?: number;
  /** Answers nothing to rcon. */
  silent?: boolean;
}

const HEAD = Buffer.from([0xff, 0xff, 0xff, 0xff]);

/** Speaks the wire format of MVDSV (hashed password) or of the original qwsv (plain password). */
export async function fakeQuakeWorld(o: FakeQwOptions = {}) {
  const mvdsv = o.software !== "qwsv";
  const players = [...(o.players ?? [])];
  const bans = new Map<string, number | null>();
  const commands: string[] = [];

  const status = () =>
    `\\*version\\${mvdsv ? "MVDSV 0.36" : "2.40"}\\*gamedir\\ktx\\hostname\\${o.hostname ?? "Fake QW"}\\map\\dm6\\maxclients\\8\\needpass\\2\n` +
    players.filter((p) => !p.spectator).map((p) => `${p.id} ${p.frags} 12 ${p.ping} "${p.name}" "base" 4 13\n`).join("");

  const table = () => {
    const num = (n: number, w: number) => String(n).padStart(w);
    if (!mvdsv) {
      return "net address      : 127.0.0.1:27500\nname               userid frags\n  address          rate ping drop\n  ---------------- ---- ---- -----\n" +
        players.map((p) => `${p.name.slice(0, 16).padEnd(16)}  ${num(p.id, 6)} ${num(p.frags, 5)}${p.spectator ? " (s)" : ""}\n  ${p.ip.padEnd(16)}${num(13, 4)} ${num(p.ping, 4)}  0.00\n`).join("") + "\n";
    }
    // The server prints the user id in the gold half of the font.
    const gold = (n: number) => Array.from(String(n), (c) => String.fromCharCode(c.charCodeAt(0) + 128)).join("");
    return "net address                 : 127.0.0.1:27500\nname               ping frags   id\n  address\n  real ip\n------------------ ---- ----- ------\n" +
      players.map((p) => `${p.name.padEnd(18)} ${num(p.ping, 4)} ${num(p.frags, 5)} ${gold(p.id).padStart(6)} ${p.spectator ? " (s)" : ""}\n${p.ip.padEnd(36)}\n`).join("") + "\n";
  };

  const run = (words: string[]): string => {
    // The server joins the words again: the quotes are gone.
    const line = words.join(" ");
    commands.push(line);
    if (o.responses?.[line] !== undefined) return o.responses[line];
    const [cmd, a, type, time] = words;
    if (cmd === "status") return table();
    if (cmd === "addip") {
      bans.set(a!, mvdsv && time ? Number(time.slice(1)) : null);
      return type && type !== "ban" ? `Wrong filter type ${type}\n` : "";
    }
    if (cmd === "removeip") return bans.delete(a!) ? "Removed.\n" : `Didn't find ${a}.\n`;
    if (cmd === "listip") {
      const ip = (s: string) => s.split(".").map((n) => n.padStart(3)).join(".");
      return "Filter list:\n" + [...bans].map(([k, s]) => `${ip(k)}${mvdsv ? ` |  ban${s ? ` | ${s} s` : ""}` : ""}\n`).join("");
    }
    if (cmd === "kick") {
      const i = players.findIndex((p) => p.id === Number(a));
      if (i >= 0) players.splice(i, 1);
      return "";
    }
    return ["map", "say", "writeip"].includes(cmd ?? "") ? "" : `Unknown command "${cmd}"\n`;
  };

  const accepts = (secret: string, args: string[]): boolean => {
    if (!mvdsv) return secret === o.password;
    const time = secret.slice(40);
    const sent = Number(Buffer.from(time, "hex").readBigUInt64LE());
    if (time.length !== 16 || Math.abs(sent - Date.now() / 1000) > 60) return false;
    const sha = createHash("sha1").update(`rcon ${o.password}${time} `);
    for (const a of args) sha.update(a).update(" ");
    return sha.digest("hex").toUpperCase() === secret.slice(0, 40);
  };

  const udp = await fakeUdp((msg, reply) => {
    if (msg.readInt32LE(0) !== -1) return;
    const line = msg.toString("latin1", 4).split("\n")[0]!;
    const print = (text: string) => reply(Buffer.concat([HEAD, Buffer.from(`n${text}\0`, "latin1")]));
    if (line === "status") return print(status());
    const [name, secret, ...args] = Array.from(line.matchAll(/"([^"]*)"|(\S+)/g), (m) => m[1] ?? m[2]!);
    if (name !== "rcon" || o.silent) return;
    if (!o.password || !accepts(secret!, args)) return print("Bad rcon_password.\n");
    const out = run(args);
    const size = o.chunk ?? 8000;
    for (let i = 0; i === 0 || i < out.length; i += size) print(out.slice(i, i + size));
  });
  return { ...udp, commands, players, bans };
}
