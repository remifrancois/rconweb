import crypto from "node:crypto";
import net from "node:net";

/** Written apart from the client's code, from the packet layout in the protocol documents. */
export function rawPacket(sequence: number, words: string[]): Buffer {
  const body = words.map((w) => {
    const text = Buffer.from(w, "utf8");
    const b = Buffer.alloc(text.length + 5);
    b.writeUInt32LE(text.length, 0);
    text.copy(b, 4);
    return b;
  });
  const size = 12 + body.reduce((n, b) => n + b.length, 0);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(sequence >>> 0, 0);
  head.writeUInt32LE(size, 4);
  head.writeUInt32LE(words.length, 8);
  return Buffer.concat([head, ...body]);
}

function readPacket(buf: Buffer): { sequence: number; words: string[]; size: number } | null {
  if (buf.length < 12 || buf.length < buf.readUInt32LE(4)) return null;
  const words: string[] = [];
  let at = 12;
  for (let i = 0; i < buf.readUInt32LE(8); i++) {
    const n = buf.readUInt32LE(at);
    words.push(buf.toString("utf8", at + 4, at + 4 + n));
    at += n + 5;
  }
  return { sequence: buf.readUInt32LE(0), words, size: buf.readUInt32LE(4) };
}

export type FakeGame = "BFBC2" | "BF3" | "BF4";

export interface FakeFrostbiteOptions {
  game?: FakeGame;
  password?: string;
  players?: { name: string; guid: string; score?: number; ping?: number }[];
  /** BFBC2: 5 words per ban. BF3 and BF4: 6 words. */
  bans?: string[][];
  /** BFBC2: [level]. BF3 and BF4: [map, mode, rounds]. */
  maps?: string[][];
  mode?: string;
  gamePassword?: boolean;
  /** Send every reply in pieces of this many bytes. */
  chunk?: number;
  /** Answers a command in place of the server: words, raw bytes, or "drop" / "silent". */
  answer?: (words: string[]) => string[] | Buffer | "drop" | "silent" | undefined;
}

const RESPONSE = 0x40000000;
const FROM_SERVER = 0x80000000;
const SALT = "0D62695F4282A7638692ED5217960C12";

export async function fakeFrostbite(opts: FakeFrostbiteOptions = {}) {
  const game = opts.game ?? "BF4";
  const password = opts.password ?? "secret";
  const maps = opts.maps ?? (game === "BFBC2" ? [["levels/mp_002"], ["levels/mp_004"]] : [["MP_Siege", "ConquestLarge0", "2"], ["MP_Prison", "RushLarge0", "2"]]);
  const bans = opts.bans ?? [];
  /** Every request received, in order. */
  const received: string[][] = [];
  /** What the client answered to our events: [sequence word, words]. */
  const acks: { sequence: number; words: string[] }[] = [];
  const sockets = new Set<net.Socket>();
  const listening = new Set<net.Socket>();
  let connections = 0;
  let eventSequence = 0;

  const block = (guids: boolean) => {
    const columns = ["name", "guid", "teamId", "squadId", "kills", "deaths", "score", "rank", "ping"];
    const players = opts.players ?? [];
    return [String(columns.length), ...columns, String(players.length),
      ...players.flatMap((p) => [p.name, guids ? p.guid : "", "1", "2", "3", "4", String(p.score ?? 0), "10", String(p.ping ?? 40)])];
  };
  // The layout of each game's document; the BF3 values are DICE's own test server answer (R20 notes).
  const serverInfo = () => {
    const map = maps[0] ?? [""];
    const common = ["Test Sérver", String(opts.players?.length ?? 0), "64", opts.mode ?? map[1] ?? "RUSH", map[0]!, "0", "2", "2", "400", "399", "0", "", "true", "true", opts.gamePassword ? "true" : "false", "135014", "21192"];
    if (game === "BFBC2") return [...common, "BC2", "8", "192.0.2.1:19567", "v1.905 | A1382 C2.277", "true", "EU"];
    return [...common, "192.0.2.1:25200", "", "true", "EU", "ams", "NL", "false", ...(game === "BF4" ? ["0", "IN_GAME"] : [])];
  };

  function handle(words: string[], s: net.Socket & { authed?: boolean }): string[] | "drop" {
    const [name, ...args] = words;
    switch (name) {
      case "version": return ["OK", game, "926998"];
      case "serverInfo": return ["OK", ...serverInfo()];
      case "listPlayers": return ["OK", ...block(false)];
      case "login.hashed": {
        if (!password) return ["PasswordNotSet"];
        if (!args.length) return ["OK", SALT];
        const hash = crypto.createHash("md5").update(Buffer.from(SALT, "hex")).update(password).digest("hex").toUpperCase();
        if (args[0] !== hash) return ["InvalidPasswordHash"];
        s.authed = true;
        return ["OK"];
      }
    }
    if (!s.authed) return ["LogInRequired"];
    const offset = Number(args[0] ?? 0);
    switch (name) {
      case "admin.eventsEnabled":
      case "eventsEnabled":
        if ((name === "eventsEnabled") !== (game === "BFBC2")) return ["UnknownCommand"];
        listening.add(s);
        return ["OK"];
      case "admin.listPlayers": return ["OK", ...block(true)];
      case "admin.kickPlayer": return (opts.players ?? []).some((p) => p.name === args[0]) ? ["OK"] : ["PlayerNotFound"];
      case "banList.list": {
        const page = bans.slice(offset, offset + 100);
        return ["OK", ...(game === "BFBC2" ? [String(page.length)] : []), ...page.flat()];
      }
      case "mapList.list": {
        if (game === "BFBC2") return ["OK", ...maps.map((m) => m[0]!)];
        const page = maps.slice(offset, offset + 100);
        return ["OK", String(page.length), "3", ...page.flat()];
      }
      case "mapList.add":
        if (args[1] === "NoSuchMode") return ["InvalidGameModeOnMap"];
        maps.push(args.slice(0, 3));
        return ["OK"];
      case "mapList.append":
        if (args[0] === "levels/nope") return ["InvalidMapName"];
        maps.push([args[0]!]);
        return ["OK"];
      case "admin.getPlaylist": return ["OK", "RUSH"];
      case "admin.supportedMaps": return ["OK", "levels/mp_002", "levels/mp_004", "../bad map"];
      case "admin.help": return ["OK", "admin.help", "admin.say", "banList.add", "banList.list", "vars.serverName"];
      case "vars.serverName": return ["OK", 'My "best" server\\1\nline'];
    }
    return /^(admin\.(say|killPlayer|runNextRound|restartRound|password)|banList\.\w+|mapList\.\w+|vars\.gamePassword)$/.test(name ?? "") ? ["OK"] : ["UnknownCommand"];
  }

  const server = net.createServer((socket: net.Socket) => {
    connections++;
    sockets.add(socket);
    let buf: Buffer = Buffer.alloc(0);
    const send = (b: Buffer) => {
      const step = opts.chunk ?? b.length;
      socket.setNoDelay(true);
      for (let i = 0; i < b.length; i += step) socket.write(b.subarray(i, i + step));
    };
    socket.on("error", () => undefined);
    socket.on("close", () => {
      sockets.delete(socket);
      listening.delete(socket);
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (let p = readPacket(buf); p; p = readPacket(buf)) {
        buf = buf.subarray(p.size);
        if (p.sequence & RESPONSE) {
          acks.push({ sequence: p.sequence, words: p.words });
          continue;
        }
        received.push(p.words);
        const reply = opts.answer?.(p.words) ?? handle(p.words, socket);
        if (reply === "drop") return void socket.destroy();
        if (reply === "silent") continue;
        send(Buffer.isBuffer(reply) ? reply : rawPacket(p.sequence + RESPONSE, reply));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    received,
    acks,
    maps,
    get connections() {
      return connections;
    },
    get open() {
      return sockets.size;
    },
    /** Sends an event to the connections that asked for them. */
    event(...words: string[]) {
      for (const s of listening) s.write(rawPacket(FROM_SERVER + eventSequence++, words));
    },
    dropAll() {
      for (const s of sockets) s.destroy();
    },
    close: () => new Promise<void>((resolve) => {
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
    }),
  };
}
