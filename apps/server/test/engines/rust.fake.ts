/**
 * Fake Rust server speaking WebRCON on 127.0.0.1, with a small WebSocket server of its own so that it can also refuse
 * a handshake without a byte, as Rust does for a wrong password. How a real server answers (messages per command,
 * no answer to unknown commands, chat with Identifier -1) follows the notes of github.com/kldzj/rcon (scripts/verify-servers/FINDINGS.md), the
 * JSON fields Facepunch's own webrcon page. Players are made up.
 */
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export interface Command {
  Identifier: number;
  Message: string;
  Name: string;
}

export function wsFrame(payload: Buffer, opcode = 1, fin = true): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0, n]) : n < 65536 ? Buffer.from([0, 126, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) {
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  head[0] = (fin ? 0x80 : 0) | opcode;
  return Buffer.concat([head, payload]);
}

export class FakeRust {
  commands: Command[] = [];
  sockets = new Set<Duplex>();
  attempts = 0;
  /** Paths asked, as received (still percent-encoded). */
  paths: string[] = [];
  /** How a wrong password is turned down. */
  refuse: "silent" | "after-open" | "401" = "silent";
  /** Never answers the client's closing message. */
  ignoreClose = false;
  /** Splits every message in fragments of this many bytes. */
  fragment = 0;
  /** Messages of the server for a command: strings, or raw objects. undefined: no such command. */
  answers: Record<string, (args: string, socket: Duplex) => (string | object)[] | undefined> = {
    playerlist: () => [JSON.stringify([
      { SteamID: "76561190000000001", OwnerSteamID: "0", DisplayName: "Jérôme ☂", Ping: 31, Address: "192.0.2.10:50000", ConnectedSeconds: 3725, VoiationLevel: 0, Health: 100 },
      { SteamID: "76561190000000002", DisplayName: 'x" 0 \\', Ping: 5.4, Address: "weird", ConnectedSeconds: 59 },
      { SteamID: 5, DisplayName: "" }, null, "junk",
    ], null, 2)],
    // Ids are bare numbers here, too large for a JavaScript number.
    bans: () => [`[{"steamid":76561190000000001,"group":"Banned","username":"\\"steamid\\": 1","notes":"x","expiry":-1},{"steamid":76561190000000003,"group":"Banned","username":"b","notes":"","expiry":${Math.floor(Date.now() / 1000) + 3600}},{"steamid":12}]`],
    say: (args) => [{ Identifier: -1, Type: "Chat", Message: JSON.stringify({ Channel: 2, Message: args, UserId: "0", Username: "SERVER", Color: "#eee", Time: 1 }, null, 2) }, ""],
    "server.save": () => ["Invalidate Network Cache took 0.00 seconds", "Saved 1,047 ents", "Saving complete", ""],
    banid: (args) => [/ \d+$/.test(args) ? "Banned User for 30 minutes: 1" : 'Banned User: 1 - "x" for "y"'],
    kick: () => ["Kicked: x"],
    unban: (args) => [`Unbanned User: ${args}`],
    "server.writecfg": () => ["Config Saved"],
    killplayer: () => [""],
  };
  private server = http.createServer((_req, res) => res.end());

  constructor(private readonly password: string) {
    this.server.on("upgrade", (req, socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
      socket.on("error", () => undefined);
      // Node keeps upgraded sockets half open: this side has to end too.
      socket.on("end", () => socket.destroy());
      this.attempts++;
      this.paths.push(req.url ?? "");
      const ok = decodeURIComponent((req.url ?? "").slice(1)) === this.password;
      if (!ok && this.refuse === "silent") return void socket.destroy();
      if (!ok && this.refuse === "401") return void socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n");
      const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      if (!ok) return void socket.end(wsFrame(Buffer.from([0x03, 0xe8]), 8));
      this.read(socket);
    });
  }

  async start(): Promise<number> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    return (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise((r) => this.server.close(r));
  }

  lines = (): string[] => this.commands.map((c) => c.Message).filter((m) => m !== "rcon.web");

  /** Sends to every connection, as the server does with its log. */
  broadcast(message: object | string): void {
    for (const s of this.sockets) this.send(s, message);
  }

  send(socket: Duplex, message: object | string): void {
    const data = Buffer.from(typeof message === "string" ? message : JSON.stringify(message), "utf8");
    if (!this.fragment) return void socket.write(wsFrame(data));
    for (let i = 0; i < data.length; i += this.fragment) socket.write(wsFrame(data.subarray(i, i + this.fragment), i ? 0 : 1, i + this.fragment >= data.length));
  }

  private read(socket: Duplex): void {
    let buf: Buffer = Buffer.alloc(0);
    socket.on("data", (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        let n = buf[1]! & 127;
        let at = 2;
        if (n === 126) {
          if (buf.length < 4) return;
          n = buf.readUInt16BE(2);
          at = 4;
        }
        if (buf.length < at + 4 + n) return;
        const mask = buf.subarray(at, at + 4);
        const body = Buffer.from(buf.subarray(at + 4, at + 4 + n).map((b, i) => b ^ mask[i % 4]!));
        const opcode = buf[0]! & 15;
        buf = buf.subarray(at + 4 + n);
        if (opcode === 8 && this.ignoreClose) continue;
        if (opcode === 8) return void socket.end(wsFrame(body, 8));
        if (opcode === 1) this.run(JSON.parse(body.toString("utf8")) as Command, socket);
      }
    });
  }

  private run(c: Command, socket: Duplex): void {
    this.commands.push(c);
    const [name = "", ...args] = c.Message.split(" ");
    const reply = name === "rcon.web" && !this.answers[name] ? ['rcon.web: "True"'] : this.answers[name]?.(args.join(" "), socket);
    for (const r of reply ?? []) this.send(socket, typeof r === "string" ? { Message: r, Identifier: c.Identifier, Type: "Generic", Stacktrace: "" } : r);
  }
}
