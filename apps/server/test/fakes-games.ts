/** Fake servers for the extra game modules: Quake III (UDP), Minecraft (RCON + Server List Ping over TCP) and GameSpy v1 (UDP). */
import dgram from "node:dgram";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { encodePacket, PacketDecoder } from "../src/protocols/source-rcon.js";

const OOB = Buffer.from([0xff, 0xff, 0xff, 0xff]);

// ------------------------------------------------------------------ Quake III

export interface FakeQ3Player {
  name: string;
  score: number;
  ping: number;
  bot?: boolean;
}

export interface FakeQ3Options {
  password?: string;
  hostname?: string;
  map?: string;
  maxClients?: number;
  players?: FakeQ3Player[];
  /** Send each rcon reply as several `print` datagrams. */
  multiPacket?: boolean;
  /** Never answer rcon (timeout test). */
  silentRcon?: boolean;
  port?: number;
  host?: string;
}

export interface FakeQ3 {
  port: number;
  commands: string[];
  players: FakeQ3Player[];
  state: { map: string };
  close: () => Promise<void>;
}

export async function fakeQ3Server(o: FakeQ3Options = {}): Promise<FakeQ3> {
  const players = [...(o.players ?? [])];
  const state = { map: o.map ?? "q3dm17" };
  const commands: string[] = [];
  const sock = dgram.createSocket("udp4");

  const statusText = () =>
    "statusResponse\n" +
    `\\sv_hostname\\${o.hostname ?? "Fake Quake III"}\\mapname\\${state.map}\\sv_maxclients\\${o.maxClients ?? 16}\\g_gametype\\0\\version\\Q3 1.32c linux-i386\\gamename\\baseq3\n` +
    players.map((p) => `${p.score} ${p.ping} "${p.name}"\n`).join("");

  const statusRcon = () =>
    `map: ${state.map}\nnum score ping name            lastmsg address               qport rate\n--- ----- ---- --------------- ------- --------------------- ----- -----\n` +
    players
      .map((p, i) => `${String(i).padStart(3)} ${String(p.score).padStart(5)} ${p.bot ? "   0" : String(p.ping).padStart(4)} ${p.name.padEnd(15)} ${String(0).padStart(7)} ${(p.bot ? "bot" : `127.0.0.${i + 2}:27960`).padEnd(21)} ${String(1000 + i).padStart(5)} 25000\n`)
      .join("");

  const run = (cmd: string): string => {
    commands.push(cmd);
    if (cmd === "status") return statusRcon();
    const map = /^map (\S+)$/.exec(cmd);
    if (map) {
      state.map = map[1]!;
      return "";
    }
    const kick = /^clientkick (\d+)$/.exec(cmd);
    if (kick) {
      players.splice(Number(kick[1]), 1);
      return "";
    }
    if (cmd.startsWith("say ")) return "";
    return `unknown command: ${cmd}\n`;
  };

  sock.on("message", (msg, rinfo) => {
    if (msg.length < 4 || msg.readInt32LE(0) !== -1) return;
    const text = msg.toString("latin1", 4);
    const reply = (s: string) => sock.send(Buffer.concat([OOB, Buffer.from(s, "latin1")]), rinfo.port, rinfo.address);
    if (text.startsWith("getstatus")) return void reply(statusText());
    const rcon = /^rcon (\S+) ([\s\S]*)$/.exec(text.replace(/\n$/, ""));
    if (rcon) {
      if (o.silentRcon) return;
      if (!o.password) return void reply("print\nNo rconpassword set on the server.\n");
      if (rcon[1] !== o.password) return void reply("print\nBad rcon_password.\n");
      const out = run(rcon[2]!);
      if (o.multiPacket && out.length > 1) {
        const half = Math.ceil(out.length / 2);
        reply(`print\n${out.slice(0, half)}`);
        reply(`print\n${out.slice(half)}`);
      } else reply(`print\n${out}`);
    }
  });
  await new Promise<void>((r) => sock.bind(o.port ?? 0, o.host ?? "127.0.0.1", r));
  return {
    port: sock.address().port,
    commands,
    players,
    state,
    close: () => new Promise<void>((r) => sock.close(() => r())),
  };
}

// ------------------------------------------------------------------ Minecraft

export interface FakeMinecraftOptions {
  password?: string;
  motd?: string;
  version?: string;
  max?: number;
  players?: string[];
  /** Fixed reply per command; unknown commands answer "Unknown or incomplete command". */
  responses?: Record<string, string>;
  rconPort?: number;
  statusPort?: number;
  host?: string;
}

export interface FakeMinecraft {
  rconPort: number;
  statusPort: number;
  commands: string[];
  players: string[];
  bans: { players: string[]; ips: string[] };
  close: () => Promise<void>;
}

const varInt = (value: number): Buffer => {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
};

export async function fakeMinecraftServer(o: FakeMinecraftOptions = {}): Promise<FakeMinecraft> {
  const players = [...(o.players ?? [])];
  const bans = { players: [] as string[], ips: [] as string[] };
  const commands: string[] = [];
  const sockets = new Set<net.Socket>();
  const max = o.max ?? 20;

  const run = (cmd: string): string => {
    commands.push(cmd);
    if (cmd in (o.responses ?? {})) return o.responses![cmd]!;
    if (cmd === "list") return `There are ${players.length} of a max of ${max} players online: ${players.join(", ")}`;
    let m = /^kick (\S+)(?: (.*))?$/.exec(cmd);
    if (m) {
      const i = players.indexOf(m[1]!);
      if (i < 0) return "No player was found";
      players.splice(i, 1);
      return `Kicked ${m[1]}: ${m[2] ?? "Kicked by an operator"}`;
    }
    m = /^ban (\S+)(?: (.*))?$/.exec(cmd);
    if (m) {
      bans.players.push(m[1]!);
      const i = players.indexOf(m[1]!);
      if (i >= 0) players.splice(i, 1);
      return `Banned ${m[1]}: ${m[2] ?? "Banned by an operator"}`;
    }
    m = /^pardon (\S+)$/.exec(cmd);
    if (m) {
      bans.players = bans.players.filter((p) => p !== m![1]);
      return `Unbanned ${m[1]}`;
    }
    m = /^ban-ip (\S+)/.exec(cmd);
    if (m) {
      bans.ips.push(m[1]!);
      return `Banned IP ${m[1]}`;
    }
    m = /^pardon-ip (\S+)$/.exec(cmd);
    if (m) {
      bans.ips = bans.ips.filter((p) => p !== m![1]);
      return `Unbanned IP ${m[1]}`;
    }
    if (cmd === "banlist players") return bans.players.length ? `There are ${bans.players.length} ban(s):\n${bans.players.map((p) => `${p} was banned by Server: Banned by an operator.`).join("\n")}` : "There are no bans";
    if (cmd === "banlist ips") return bans.ips.length ? `There are ${bans.ips.length} ban(s):\n${bans.ips.map((p) => `${p} was banned by Server: Banned by an operator.`).join("\n")}` : "There are no bans";
    if (/^(say|time set|weather|difficulty|gamemode|save-all|whitelist|op|deop)\b/.test(cmd)) return "";
    return "Unknown or incomplete command, see below for error";
  };

  const rcon = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    sock.on("error", () => undefined);
    const dec = new PacketDecoder();
    let authed = false;
    sock.on("data", (d) => {
      let packets: ReturnType<PacketDecoder["push"]>;
      try {
        packets = dec.push(d);
      } catch {
        sock.destroy(); // not RCON (e.g. a status ping on the wrong port): drop it like a real server
        return;
      }
      for (const p of packets) {
        if (p.type === 3) {
          authed = p.body === o.password;
          sock.write(encodePacket(authed ? p.id : -1, 2, ""));
        } else if (p.type === 2 && authed) {
          const text = run(p.body);
          if (text.length === 0) sock.write(encodePacket(p.id, 0, ""));
          // Real servers cut replies at 4096 bytes.
          for (let i = 0; i < text.length; i += 4096) sock.write(encodePacket(p.id, 0, text.slice(i, i + 4096)));
        } else if (!authed) sock.destroy();
        else sock.write(encodePacket(p.id, 0, `Unknown request ${p.type.toString(16)}`));
      }
    });
  });

  const status = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    sock.on("error", () => undefined);
    let buf: Buffer = Buffer.alloc(0);
    let answered = false;
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      // handshake packet, then status request (length 1, id 0)
      if (answered || !buf.includes(Buffer.from([0x01, 0x00]))) return;
      answered = true;
      const json = JSON.stringify({
        version: { name: o.version ?? "1.21.4", protocol: 769 },
        players: { max, online: players.length, sample: players.map((name) => ({ name, id: "00000000-0000-0000-0000-000000000000" })) },
        description: { text: o.motd ?? "A Fake Minecraft Server" },
      });
      const body = Buffer.from(json, "utf8");
      const payload = Buffer.concat([varInt(0), varInt(body.length), body]);
      const packet = Buffer.concat([varInt(payload.length), payload]);
      // Deliver in two chunks to exercise reassembly.
      const cut = Math.floor(packet.length / 2);
      sock.write(packet.subarray(0, cut));
      setTimeout(() => sock.write(packet.subarray(cut)), 10);
    });
  });

  const host = o.host ?? "127.0.0.1";
  await Promise.all([
    new Promise<void>((r) => rcon.listen(o.rconPort ?? 0, host, r)),
    new Promise<void>((r) => status.listen(o.statusPort ?? 0, host, r)),
  ]);
  return {
    rconPort: (rcon.address() as AddressInfo).port,
    statusPort: (status.address() as AddressInfo).port,
    commands,
    players,
    get bans() {
      return bans;
    },
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        let n = 2;
        const done = () => --n === 0 && r();
        rcon.close(done);
        status.close(done);
      }),
  };
}

// ------------------------------------------------------------------ GameSpy v1 (Unreal Tournament)

export interface FakeGameSpyOptions {
  hostname?: string;
  mapname?: string;
  gametype?: string;
  maxplayers?: number;
  players?: { name: string; frags: number; ping: number }[];
  /** Send the answer in this many datagrams (the last one carries \final\). */
  packets?: number;
  port?: number;
  host?: string;
}

export async function fakeGameSpyServer(o: FakeGameSpyOptions = {}): Promise<{ port: number; close: () => Promise<void> }> {
  const sock = dgram.createSocket("udp4");
  const players = o.players ?? [];
  sock.on("message", (msg, rinfo) => {
    if (msg.toString("latin1").trim() !== "\\status\\") return;
    const pairs: string[] = [
      `\\hostname\\${o.hostname ?? "Fake UT"}`,
      "\\hostport\\7777",
      `\\maptitle\\${o.mapname ?? "DM-Deck16"}`,
      `\\mapname\\${o.mapname ?? "DM-Deck16"}`,
      `\\gametype\\${o.gametype ?? "DeathMatchPlus"}`,
      `\\numplayers\\${players.length}`,
      `\\maxplayers\\${o.maxplayers ?? 16}`,
      "\\gamemode\\openplaying",
      "\\gamever\\436",
      ...players.flatMap((p, i) => [`\\player_${i}\\${p.name}`, `\\frags_${i}\\${p.frags}`, `\\ping_${i}\\${p.ping}`, `\\team_${i}\\0`]),
    ];
    const count = Math.max(1, o.packets ?? 1);
    const per = Math.ceil(pairs.length / count);
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const body = pairs.slice(i * per, (i + 1) * per).join("");
      out.push(i === count - 1 ? `${body}\\final\\\\queryid\\9.${i + 1}` : `${body}\\queryid\\9.${i + 1}`);
    }
    // Out of order, to check reassembly by queryid.
    for (const p of [...out].reverse()) sock.send(Buffer.from(p, "latin1"), rinfo.port, rinfo.address);
  });
  await new Promise<void>((r) => sock.bind(o.port ?? 0, o.host ?? "127.0.0.1", r));
  return { port: sock.address().port, close: () => new Promise<void>((r) => sock.close(() => r())) };
}
