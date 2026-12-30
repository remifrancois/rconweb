import { fakeUdp } from "./quakeworld.fake.js";

const HEAD = "\xff\xff\xff\xff\x01";

export interface FakeMohPlayer {
  /** One character per byte. */
  name: string;
  kills: number;
  ping: number;
  ip: string;
}

export interface FakeMohOptions {
  password?: string;
  /** false: the 2002 server, without address bans. */
  openMohaa?: boolean;
  players?: FakeMohPlayer[];
  responses?: Record<string, string>;
  chunk?: number;
  silent?: boolean;
  noStatus?: boolean;
}

export async function fakeMoh(o: FakeMohOptions = {}) {
  const players = [...(o.players ?? [])];
  const bans: { ip: string; reason: string }[] = [];
  const commands: string[] = [];
  // Settings of a real 1.11 server, from the icculus.org mohaa list (October 2002), without its names.
  const status = () =>
    "statusResponse\n\\cheats\\0\\deathmatch\\1\\version\\Medal of Honor Allied Assault 1.11 linux-i386 Jul 23 2002\\protocol\\8\\mapname\\obj/obj_team2" +
    "\\sv_hostname\\Fake MOH\\sv_maxclients\\24\\sv_maplist\\obj/obj_team1 obj/obj_team2\\g_gametype\\4\\g_gametypestring\\Objective-Match\n" +
    players.map((p) => `${p.ping} "${p.name}"\n`).join("");
  const run = (line: string): string => {
    commands.push(line);
    if (o.responses?.[line] !== undefined) return o.responses[line];
    if (line === "status") {
      return "map: obj/obj_team2\nnum score ping name            lastmsg address               qport rate\n--- ----- ---- --------------- ------- --------------------- ----- -----\n" +
        players.map((p, i) => `${String(i).padStart(3)} ${String(p.kills).padStart(5)} ${String(p.ping).padStart(4)} ${p.name.padEnd(15)} ${"0".padStart(7)} ${`${p.ip}:12203`.padEnd(21)} ${String(1000 + i).padStart(5)} ${"25000".padStart(5)}\n`).join("") + "\n";
    }
    const kick = /^clientkick (\d+)$/.exec(line);
    if (kick) players.splice(Number(kick[1]), 1);
    if (o.openMohaa === false) return "";
    const ban = /^banaddr (\S+)(?: "(.*)")?$/.exec(line);
    if (ban) {
      if (bans.some((b) => b.ip === ban[1])) return `Error: Ban ${ban[1]}/32 supersedes ban ${ban[1]}/32\n`;
      bans.push({ ip: ban[1]!, reason: ban[2] ?? "" });
      return `Added ban: ${ban[1]}/32\n`;
    }
    if (line === "listbans") return bans.map((b, i) => `Ban #${i + 1}: ${b.ip}/32${b.reason ? ` - Reason: ${b.reason}` : ""}\n`).join("") + "Except #1: 192.0.2.200/32\n";
    const del = /^bandel (\S+)$/.exec(line);
    if (del) bans.splice(bans.findIndex((b) => b.ip === del[1]), 1);
    return "";
  };
  const udp = await fakeUdp((msg, reply) => {
    // Real servers skip the direction byte without checking it; the fake one insists.
    if (msg.readInt32LE(0) !== -1 || msg[4] !== 2) return;
    const send = (s: string) => reply(Buffer.from(HEAD + s, "latin1"));
    const line = msg.toString("latin1", 5).split("\n")[0]!;
    if (line === "getstatus" && !o.noStatus) return send(status());
    const rcon = /^rcon (\S+) (.*)$/.exec(line);
    if (!rcon || o.silent) return;
    if (!o.password) return send("print\nNo rconpassword set on the server.\n");
    if (rcon[1] !== o.password) return send("print\nBad rconpassword.\n");
    const out = run(rcon[2]!);
    const size = o.chunk ?? 8000;
    for (let i = 0; i === 0 || i < out.length; i += size) send(`print\n${out.slice(i, i + size)}`);
  });
  return { ...udp, commands, players, bans };
}

/** The GameSpy query port of the same server. */
export const fakeMohGameSpy = (players: FakeMohPlayer[], hostport: number) =>
  fakeUdp((_msg, reply) =>
    reply(Buffer.from(
      `\\gamename\\mohaa\\gamever\\1.11\\hostname\\Fake MOH\\hostport\\${hostport}\\mapname\\obj_team2\\gametype\\Objective-Match\\numplayers\\${players.length}\\maxplayers\\24` +
      `${players.map((p, i) => `\\player_${i}\\${p.name}\\frags_${i}\\${p.kills}\\deaths_${i}\\0\\ping_${i}\\${p.ping}`).join("")}\\final\\\\queryid\\1.1`,
      "latin1",
    )),
  );
