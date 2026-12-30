import { fakeUdp } from "./quakeworld.fake.js";

const i16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeInt16LE(n);
  return b;
};
const i32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n);
  return b;
};
const str = (s: string) => Buffer.from(`${s}\0`, "latin1");
const HEAD = Buffer.from([0xff, 0xff]);

export interface FakeId4Player {
  slot: number;
  name: string;
  ping: number;
  clan?: string;
}

export interface FakeId4Options {
  game?: "doom3" | "quake4";
  password?: string;
  info?: Record<string, string>;
  players?: FakeId4Player[];
  responses?: Record<string, string>;
  chunk?: number;
  silent?: boolean;
}

/** The infoResponse datagram, laid out like idAsyncServer::ProcessGetInfoMessage in the Doom 3 GPL source. */
export function infoResponse(o: FakeId4Options, challenge: number): Buffer {
  const q4 = o.game === "quake4";
  const vars = o.info ?? { si_name: "^1Fake ^7Server", si_map: q4 ? "mp/q4dm1" : "game/mp/d3dm1", si_maxPlayers: "4", si_usePass: "1", si_gameType: "deathmatch", si_version: "DOOM 1.3.1.1304" };
  return Buffer.concat([
    HEAD, str("infoResponse"), i32(challenge), i32(q4 ? (2 << 16) | 85 : (1 << 16) | 41),
    ...Object.entries(vars).flatMap(([k, v]) => [str(k), str(v)]), str(""), str(""),
    ...(o.players ?? []).flatMap((p) => [Buffer.from([p.slot]), i16(p.ping), i32(16000), str(p.name), ...(q4 ? [str(p.clan ?? "")] : [])]),
    Buffer.from([32]), i32(7),
  ]);
}

export async function fakeIdTech4(o: FakeId4Options = {}) {
  const players = [...(o.players ?? [])];
  const commands: string[] = [];
  // Quake 4 puts "1" before the text ids it took from Doom 3.
  const text = (id: string) => `#str_${o.game === "quake4" ? "1" : ""}${id}`;
  const run = (line: string): string => {
    commands.push(line);
    if (o.responses?.[line] !== undefined) return o.responses[line];
    if (line === "serverInfo") {
      return `server 'Fake Server' IP = 127.0.0.1:27666\nprotocol 1.41 OS mask 0x7\n'si_name' = 'client  9: x, ping = 1, rate = 1'\n` +
        players.map((p) => `client ${String(p.slot).padStart(2)}: ${p.name}, ping = ${p.ping}, rate = 16000\n`).join("");
    }
    const kick = /^kick (\d+)$/.exec(line);
    if (kick) players.splice(players.findIndex((p) => p.slot === Number(kick[1])), 1);
    return "";
  };
  const udp = await fakeUdp((msg, reply) => {
    if (msg.readUInt16LE(0) !== 0xffff) return;
    const end = msg.indexOf(0, 2);
    const name = msg.toString("latin1", 2, end);
    if (name === "getInfo") return reply(infoResponse({ ...o, players }, msg.readInt32LE(end + 1)));
    if (name !== "rcon" || o.silent) return;
    const print = (opcode: number, s: string) => reply(Buffer.concat([HEAD, str("print"), i32(opcode), str(s)]));
    const [password, command] = msg.toString("latin1", end + 1).split("\0");
    if (!o.password) return print(0, text("04846"));
    if (password!.toLowerCase() !== o.password.toLowerCase()) return print(0, text("04847"));
    const out = run(command!);
    if (!out) return print(2, text("04848"));
    // The server flushes its 952-byte buffer.
    const size = o.chunk ?? 951;
    for (let i = 0; i < out.length; i += size) print(2, out.slice(i, i + size));
  });
  return { ...udp, commands, players };
}
