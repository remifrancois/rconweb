import dgram from "node:dgram";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { encodePacket, PacketDecoder, SERVERDATA_AUTH, SERVERDATA_AUTH_RESPONSE, SERVERDATA_EXECCOMMAND, SERVERDATA_RESPONSE_VALUE } from "../src/protocols/source-rcon.js";

export interface FakeSourceOptions {
  password: string;
  /** Map command -> response text. Unknown commands echo "Unknown command". */
  responses: Record<string, string>;
  /** Mirror the empty RESPONSE_VALUE terminator like srcds does. */
  mirror?: boolean;
  /** Split responses into chunks of this many bytes (multi-packet responses). */
  chunk?: number;
  /** Write responses one byte at a time to exercise TCP reassembly. */
  trickle?: boolean;
  port?: number;
  host?: string;
  /** Dynamic responses; return undefined to fall back to `responses`. */
  onCommand?: (command: string) => string | undefined;
}

export async function fakeSourceServer(o: FakeSourceOptions): Promise<{ port: number; close: () => Promise<void>; commands: string[] }> {
  const commands: string[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    const dec = new PacketDecoder();
    let authed = false;
    const write = (buf: Buffer) => {
      if (!o.trickle) return sock.write(buf);
      for (const b of buf) sock.write(Buffer.from([b]));
    };
    sock.on("error", () => undefined);
    sock.on("data", (d) => {
      let packets: ReturnType<PacketDecoder["push"]>;
      try {
        packets = dec.push(d);
      } catch {
        sock.destroy(); // not RCON: drop it like a real server would
        return;
      }
      for (const p of packets) {
        if (p.type === SERVERDATA_AUTH) {
          write(encodePacket(p.id, SERVERDATA_RESPONSE_VALUE, ""));
          const ok = p.body === o.password;
          authed = ok;
          write(encodePacket(ok ? p.id : -1, SERVERDATA_AUTH_RESPONSE, ""));
          continue;
        }
        if (!authed) {
          sock.destroy();
          return;
        }
        if (p.type === SERVERDATA_EXECCOMMAND) {
          commands.push(p.body);
          const text = o.onCommand?.(p.body) ?? o.responses[p.body] ?? `Unknown command "${p.body}"\n`;
          const size = o.chunk ?? 4000;
          for (let i = 0; i < text.length; i += size) {
            write(encodePacket(p.id, SERVERDATA_RESPONSE_VALUE, text.slice(i, i + size)));
          }
          if (text.length === 0) continue;
        } else if (p.type === SERVERDATA_RESPONSE_VALUE && o.mirror !== false) {
          write(encodePacket(p.id, SERVERDATA_RESPONSE_VALUE, ""));
          const quirk = Buffer.alloc(4 + 14);
          quirk.writeInt32LE(14, 0);
          quirk.writeInt32LE(p.id, 4);
          quirk.writeInt32LE(0, 8);
          quirk.writeUInt8(0x01, 13);
          write(quirk);
        }
      }
    });
  });
  await new Promise<void>((r) => server.listen(o.port ?? 0, o.host ?? "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    commands,
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}

const FF = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const cstr = (s: string) => Buffer.concat([Buffer.from(s, "utf8"), Buffer.from([0])]);

/** A UDP server speaking GoldSrc RCON and A2S (Source or GoldSrc 'm' info format). */
export async function fakeUdpServer(o: {
  password?: string;
  responses?: Record<string, string>;
  infoFormat?: "source" | "goldsrc";
  /** Source-format A2S_INFO identity (defaults: CS2). */
  folder?: string;
  appId?: number;
  gameName?: string;
  /** Split the rcon reply into several GoldSrc split packets. */
  splitRcon?: boolean;
  port?: number;
  host?: string;
  /** Dynamic RCON replies; return undefined to fall back to `responses`. */
  onCommand?: (command: string) => string | undefined;
}): Promise<{ port: number; close: () => Promise<void> }> {
  const sock = dgram.createSocket("udp4");
  const challenge = Buffer.from([0x11, 0x22, 0x33, 0x44]);
  const rconChallenge = "123456789";

  sock.on("message", (msg, rinfo) => {
    const reply = (b: Buffer) => sock.send(b, rinfo.port, rinfo.address);
    if (msg.readInt32LE(0) !== -1) return;
    const type = msg[4];
    const text = msg.subarray(4).toString("latin1");

    if (text.startsWith("challenge rcon")) {
      reply(Buffer.concat([FF, Buffer.from(`challenge rcon ${rconChallenge}\n`)]));
      return;
    }
    const rcon = /^rcon (\d+) "(.*)" (.*)\n$/.exec(text);
    if (rcon) {
      const [, ch, pw, cmd] = rcon;
      let out: string;
      if (ch !== rconChallenge) out = "Bad challenge.\n";
      else if (pw !== o.password) out = "Bad rcon_password.\n";
      else out = o.onCommand?.(cmd!) ?? o.responses?.[cmd!] ?? (cmd!.startsWith("echo ") ? `${cmd!.slice(5)}\n` : `Unknown command: ${cmd}\n`);
      const payload = Buffer.concat([FF, Buffer.from("l" + out + "\0", "latin1")]);
      if (!o.splitRcon) return reply(payload);
      const half = Math.ceil(payload.length / 2);
      const parts = [payload.subarray(0, half), payload.subarray(half)];
      // send out of order to check reassembly
      [1, 0].forEach((i) => {
        const head = Buffer.alloc(9);
        head.writeInt32LE(-2, 0);
        head.writeInt32LE(42, 4);
        head.writeUInt8((i << 4) | parts.length, 8);
        reply(Buffer.concat([head, parts[i]!]));
      });
      return;
    }

    if (type === 0x54) {
      const got = msg.subarray(msg.length - 4);
      if (o.infoFormat !== "goldsrc" && !got.equals(challenge)) {
        reply(Buffer.concat([FF, Buffer.from([0x41]), challenge]));
        return;
      }
      if (o.infoFormat === "goldsrc") {
        reply(
          Buffer.concat([
            FF,
            Buffer.from([0x6d]),
            cstr("127.0.0.1:27015"),
            cstr("Old School 1.6"),
            cstr("de_dust2"),
            cstr("cstrike"),
            cstr("Counter-Strike"),
            Buffer.from([5, 32, 47, 0x64, 0x6c, 0, 1]),
            cstr("www.counter-strike.net"),
            cstr(""),
            Buffer.from([0]),
            Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
            Buffer.from([1, 2]), // vac, bots
          ]),
        );
        return;
      }
      const edf = Buffer.from([0x80 | 0x20]);
      const gamePort = Buffer.alloc(2);
      gamePort.writeUInt16LE(27015);
      reply(
        Buffer.concat([
          FF,
          Buffer.from([0x49, 17]),
          cstr("LAN Party #1"),
          cstr("de_mirage"),
          cstr(o.folder ?? "csgo"),
          cstr(o.gameName ?? "Counter-Strike 2"),
          Buffer.from([(o.appId ?? 730) & 0xff, (o.appId ?? 730) >> 8]),
          Buffer.from([3, 10, 1, 0x64, 0x6c, 0, 1]),
          cstr("1.40.1.2"),
          edf,
          gamePort,
          cstr("secure,competitive"),
        ]),
      );
      return;
    }

    if (type === 0x55) {
      const got = msg.subarray(5, 9);
      if (!got.equals(challenge)) {
        reply(Buffer.concat([FF, Buffer.from([0x41]), challenge]));
        return;
      }
      const player = (i: number, name: string, score: number, dur: number) => {
        const b = Buffer.alloc(8);
        b.writeInt32LE(score, 0);
        b.writeFloatLE(dur, 4);
        return Buffer.concat([Buffer.from([i]), cstr(name), b]);
      };
      reply(Buffer.concat([FF, Buffer.from([0x44, 2]), player(0, "s1mple", 21, 754.4), player(1, "ZywOo", 25, 61)]));
    }
  });

  await new Promise<void>((r) => sock.bind(o.port ?? 0, o.host ?? "127.0.0.1", r));
  return {
    port: sock.address().port,
    close: () => new Promise<void>((r) => sock.close(() => r())),
  };
}
