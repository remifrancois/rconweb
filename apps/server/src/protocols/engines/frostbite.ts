/**
 * Frostbite remote administration: Battlefield: Bad Company 2, Battlefield 3 and Battlefield 4.
 * One TCP connection carries requests both ways: ours, and the server's events, which must all be answered "OK".
 *
 *   -> login.hashed                 <- OK <salt, hex>
 *   -> login.hashed <MD5, hex>      <- OK            MD5(salt bytes + password)
 *   -> admin.eventsEnabled true     <- OK            then <- player.onChat <name> <text> all   -> OK
 *
 * `serverInfo`, `version` and `listPlayers` work before the login: they are the public status.
 *
 * Two commands are the panel's own, because the game needs an answer from one command to write the next:
 *   panel.changeMap <map>[/<gamemode>]                 finds (or adds) the map in the map list, then switches to it
 *   panel.ban guid|name|ip <id> <minutes> [reason]     0 minutes = permanent
 */
import crypto from "node:crypto";
import net from "node:net";
import { GAMES, type A2SPlayer, type BanEntry, type Player } from "@rcon/shared";
import { CommandError, blankInfo, blankPlayer, type Exec, type ProtocolDriver, type RconClient, type ServerInfoResult, type StreamEvent } from "../types.js";
import { FrostbiteDecoder, SEQUENCE_MASK, encodeFrostbite, formatReply, parseReply, quoteWord, splitWords, toInt } from "./frostbite-wire.js";

/** The server is not reading our answers: stop before they pile up in memory. */
const MAX_UNSENT = 1024 * 1024;
/** Lists come 100 entries at a time. */
const MAX_PAGES = 100;
const MAX_REASON = 80;

const statusError = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
/** One printable line. */
const clean = (s: string, max = 1000) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, max);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const EXPLAIN: Record<string, string> = {
  UnknownCommand: "this server doesn't know that command",
  InvalidArguments: "wrong or missing arguments",
  TooLongMessage: "the message must be shorter than 128 characters (100 on Bad Company 2)",
  PlayerNotFound: "no player with exactly that name",
  InvalidMap: "unknown map name",
  InvalidMapName: "this map doesn't exist in the current playlist",
  InvalidGameModeOnMap: "the map can't be played in this game mode",
  InvalidPbServerCommand: 'write the whole PunkBuster command in quotes, starting with pb_sv_',
  CommandDisallowedOnRanked: "not allowed on a ranked server",
  CommandDisallowedOnOfficial: "not allowed on an official server",
};

function replyError(words: string[]): Error {
  const code = clean(words[0] ?? "", 100) || "Empty reply";
  const detail = words.slice(1, 6).map((w) => clean(w, 100)).join(" ");
  const why = Object.hasOwn(EXPLAIN, code) ? `: ${EXPLAIN[code]}` : "";
  return new CommandError(`${code}${detail ? ` ${detail}` : ""}${why}`);
}

// ---------------------------------------------------------------- connection

interface Pending {
  resolve: (words: string[]) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/** One TCP connection: numbers our requests, matches the answers and acknowledges the server's requests. */
class Link {
  private socket: net.Socket | null = null;
  private readonly decoder = new FrostbiteDecoder();
  private readonly pending = new Map<number, Pending>();
  private sequence = 0;
  private error: Error | null = null;

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs: number,
    private readonly onEvent: (words: string[]) => void = () => undefined,
  ) {}

  get alive(): boolean {
    return !!this.socket && !this.error;
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      this.socket = socket;
      socket.setNoDelay(true);
      // Events can be hours apart: notice a peer that is gone.
      socket.setKeepAlive(true, 30_000);
      const timer = setTimeout(() => this.close(new Error("RCON connection timed out")), this.timeoutMs);
      socket.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.on("error", (e) => this.close(e));
      socket.on("close", () => {
        clearTimeout(timer);
        this.close(new Error("RCON connection closed"));
        reject(this.error!);
      });
      socket.on("data", (chunk) => {
        try {
          for (const p of this.decoder.push(chunk)) {
            if (this.error) return;
            if (p.response) this.answered(p.sequence, p.words);
            else this.requested(p.sequence, p.fromServer, p.words);
          }
        } catch (e) {
          this.close(e as Error);
        }
      });
    });
  }

  private answered(sequence: number, words: string[]): void {
    const p = this.pending.get(sequence);
    if (!p) return;
    this.pending.delete(sequence);
    clearTimeout(p.timer);
    if (words.length) p.resolve(words);
    else p.reject(new Error("Malformed RCON reply (no words)"));
  }

  private requested(sequence: number, fromServer: boolean, words: string[]): void {
    // Same number, same origin bit, plus the response bit.
    this.socket!.write(encodeFrostbite({ fromServer, response: true, sequence, words: ["OK"] }));
    if (this.socket!.writableLength > MAX_UNSENT) return this.close(new Error("RCON server stopped reading"));
    try {
      this.onEvent(words);
    } catch {
      /* a consumer's problem, not the connection's */
    }
  }

  /** The words of the answer, status word included. */
  request(words: string[]): Promise<string[]> {
    return new Promise((resolve, reject) => {
      if (!this.alive) return reject(this.error ?? new Error("RCON not connected"));
      const sequence = this.sequence;
      const packet = encodeFrostbite({ fromServer: false, response: false, sequence, words });
      this.sequence = (sequence + 1) & SEQUENCE_MASK;
      const timer = setTimeout(() => this.close(new Error("RCON timed out (no reply from the server)")), this.timeoutMs);
      this.pending.set(sequence, { resolve, reject, timer });
      this.socket!.write(packet);
    });
  }

  close(reason: Error): void {
    if (this.error) return;
    this.error = reason;
    this.socket?.destroy();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(reason);
    }
    this.pending.clear();
  }
}

// ---------------------------------------------------------------- replies

export interface FrostbiteServerInfo {
  name: string;
  players: number;
  maxPlayers: number;
  mode: string;
  map: string;
  roundsTotal: number;
  password: boolean;
}

/**
 * Words of a serverInfo answer, without "OK". The games only differ after hasGamePassword:
 * name, players, max, mode, map, rounds played, rounds total, <n> scores[n] target, online state, ranked, PunkBuster, password...
 */
export function parseServerInfo(w: string[]): FrostbiteServerInfo {
  if (w.length < 7) throw new Error("Unexpected serverInfo reply");
  const teams = Math.min(16, Math.max(0, toInt(w[7]) ?? 0));
  const count = (s: string | undefined) => Math.min(10_000, Math.max(0, toInt(s) ?? 0));
  return {
    name: clean(w[0]!, 256),
    players: count(w[1]),
    maxPlayers: count(w[2]),
    mode: clean(w[3]!, 64),
    map: clean(w[4]!, 128),
    roundsTotal: count(w[6]),
    password: w[7 + teams + 5] === "true",
  };
}

/** Player info block: <n> <n column names> <player count> <n values per player>. */
export function parsePlayerBlock(w: string[]): Player[] {
  const n = toInt(w[0]) ?? 0;
  const count = toInt(w[n + 1]) ?? -1;
  if (n < 1 || n > 64 || count < 0 || w.length < n + 2 + n * count) throw new Error("Unexpected player list");
  const column = (name: string) => w.slice(1, n + 1).indexOf(name);
  const [name, guid, score, ping] = [column("name"), column("guid"), column("score"), column("ping")];
  if (name < 0) throw new Error("Unexpected player list");
  return Array.from({ length: count }, (_, i) => {
    const row = w.slice(n + 2 + i * n, n + 2 + (i + 1) * n);
    const id = row[guid] ?? "";
    const ms = toInt(row[ping]);
    return {
      ...blankPlayer(row[name]!),
      // Empty until the player is authenticated, zeroes when we are not logged in.
      steamId: /^[A-Za-z0-9_]{1,64}$/.test(id) && !/^(EA_)?0*$/.test(id) ? id : null,
      score: toInt(row[score]),
      // 65535 = not measured yet.
      ping: ms !== null && ms >= 0 && ms < 65_535 ? ms : null,
    };
  });
}

/** Bad Company 2: <count> then 5 words per ban. Battlefield 3 and 4: 6 words per ban, no count. */
export function parseBanPage(w: string[]): BanEntry[] {
  const counted = toInt(w[0]) !== null;
  const width = counted ? 5 : 6;
  const list = counted ? w.slice(1) : w;
  if (list.length % width) throw new Error("Unexpected ban list");
  return Array.from({ length: list.length / width }, (_, i) => {
    const [type, value, length, seconds] = list.slice(i * width, i * width + 4) as [string, string, string, string];
    // Bans counted in rounds have no duration: 0, because null would say "permanent".
    const minutes = length === "perm" ? null : length === "seconds" ? Math.ceil(Math.max(0, toInt(seconds) ?? 0) / 60) : 0;
    return { kind: type === "ip" ? "ip" : "id", value, minutes };
  });
}

interface MapEntry {
  map: string;
  mode: string;
}

/** Battlefield 3 and 4: <map count> <words per map> then <map> <gamemode> <rounds> (and maybe more) per map. */
export function parseMapPage(w: string[]): MapEntry[] {
  const count = toInt(w[0]) ?? -1;
  const width = toInt(w[1]) ?? 0;
  if (count === 0) return [];
  if (count < 0 || width < 2 || width > 64 || w.length < 2 + count * width) throw new Error("Unexpected map list");
  return Array.from({ length: count }, (_, i) => ({ map: w[2 + i * width]!, mode: w[3 + i * width]! }));
}

/** Reads a list by increasing offset until the server has no more, as the documents ask. */
async function allPages<T>(page: (offset: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  let last = "";
  for (let i = 0; i < MAX_PAGES; i++) {
    const got = await page(all.length);
    // A server that ignores the offset would repeat its first page for ever.
    const key = JSON.stringify(got);
    if (!got.length || key === last) break;
    last = key;
    all.push(...got);
  }
  return all;
}

// ---------------------------------------------------------------- events

/** What an event of the server becomes in the live tab. */
export function eventToStream(w: string[]): StreamEvent | null {
  const [event, a = "", b = "", c = "", d = ""] = w.slice(0, 5).map((x) => clean(x));
  if (!event) return null;
  const log = (text: string): StreamEvent | null => (text ? { kind: "log", text: text.slice(0, 1000) } : null);
  switch (event) {
    case "player.onChat":
      // <name> <text> all | team <id> | squad <id> <id> | player <name>
      return w.length < 3 ? null : { kind: "chat", name: a || "?", message: b, teamOnly: w.length > 3 && c !== "all" };
    case "punkBuster.onMessage":
      return log(a);
    case "player.onKill":
      return log(!a || a === b ? `${b} died (${c})` : `${a} killed ${b} with ${c}${d === "true" ? " (headshot)" : ""}`);
    case "player.onJoin":
      return log(`${a} joined${b ? ` (${b})` : ""}`);
    case "player.onLeave":
      return log(`${a} left`);
    case "player.onKicked":
      return log(`${a} was kicked${b ? `: ${b}` : ""}`);
    case "server.onLevelLoaded":
      return log(`Map loaded: ${a} (${b})`);
    case "server.onLoadingLevel":
      return log(`Loading map: ${a}`);
    case "server.onRoundOver":
      return log(`Round over, team ${a} won`);
    default:
      return log(clean(w.slice(0, 60).map(quoteWord).join(" ")));
  }
}

// ---------------------------------------------------------------- client

/** The connection belongs to the panel: these would break the login or the live log for everyone using it. */
const RESERVED = new Set(["login.plaintext", "login.hashed", "logout", "quit"]);
const EVENTS = new Set(["admin.eventsenabled", "eventsenabled"]);
const ADMIN_PASSWORD = new Set(["admin.password", "vars.adminpassword"]);

export interface FrostbiteOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
}

export class FrostbiteClient implements RconClient {
  private link: Link | null = null;
  private ready = false;
  private closed = false;
  private refused: Error | null = null;
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listener: ((e: StreamEvent) => void) | null = null;
  private events = false;
  private game: string | null = null;

  constructor(private readonly opts: FrostbiteOptions) {
    if (/[\u0000-\u001f\u007f]/.test(opts.password)) throw new Error("RCON password may not contain control characters");
  }

  get connected(): boolean {
    return this.ready && !!this.link?.alive;
  }

  connect(): Promise<void> {
    if (this.closed) return Promise.reject(new Error("RCON connection closed"));
    // A refused password is never sent twice by the same client.
    if (this.refused) return Promise.reject(this.refused);
    if (this.connected) return Promise.resolve();
    this.connecting ??= this.open().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async open(): Promise<void> {
    this.ready = false;
    this.events = false;
    this.game = null;
    const link = new Link(this.opts.host, this.opts.port, this.opts.timeoutMs ?? 8000, (words) => {
      const e = this.listener && eventToStream(words);
      if (e) this.listener?.(e);
    });
    this.link = link;
    try {
      await link.open();
      await this.login(link);
      if (this.listener) await this.enableEvents(link);
      this.ready = true;
    } catch (e) {
      link.close(e as Error);
      throw e;
    }
  }

  private async login(link: Link): Promise<void> {
    const refuse = (why: string) => (this.refused = new Error(`RCON authentication failed: ${why}`));
    const [status, salt = ""] = await link.request(["login.hashed"]);
    if (status === "PasswordNotSet") throw refuse("the server has no admin password set");
    if (status !== "OK" || !/^(?:[0-9A-Fa-f]{2}){1,64}$/.test(salt)) throw new Error("The server didn't offer the hashed login");
    // MD5 is what the protocol specifies.
    const hash = crypto.createHash("md5").update(Buffer.from(salt, "hex")).update(this.opts.password, "utf8").digest("hex").toUpperCase();
    const [result] = await link.request(["login.hashed", hash]);
    if (result === "OK") return;
    throw refuse(result === "InvalidPasswordHash" || result === "InvalidPassword" ? "wrong password" : `the server answered ${clean(result ?? "", 60)}`);
  }

  private async enableEvents(link: Link): Promise<void> {
    let r = await link.request(["admin.eventsEnabled", "true"]);
    // Bad Company 2 has the same command without the prefix.
    if (r[0] === "UnknownCommand") r = await link.request(["eventsEnabled", "true"]);
    if (r[0] !== "OK") throw replyError(r);
    this.events = true;
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = async () => {
      await this.connect();
      return job();
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async exec(command: string): Promise<string> {
    const words = splitWords(command);
    const name = (words[0] ?? "").toLowerCase();
    if (!name) throw new CommandError("Empty command");
    if (RESERVED.has(name) || (EVENTS.has(name) && words.length > 1)) throw new CommandError(`The panel handles ${words[0]} itself`);
    if (ADMIN_PASSWORD.has(name) && words.length === 1) return "The panel does not show the admin password";
    return this.enqueue(() => {
      if (name === "panel.changemap") return this.changeMap(words.slice(1));
      if (name === "panel.ban") return this.ban(words.slice(1));
      return this.run(words).then((r) => formatReply(words[0]!, r));
    });
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    this.listener = on;
    try {
      // connect() already turns the events on when it opens a new connection.
      await this.enqueue(async () => {
        if (!this.events) await this.enableEvents(this.link!);
      });
    } catch (e) {
      this.listener = null;
      throw e;
    }
  }

  close(): void {
    this.closed = true;
    this.listener = null;
    this.link?.close(new Error("RCON connection closed"));
  }

  /** Sends one command and returns the words after "OK". */
  private async run(words: string[]): Promise<string[]> {
    const r = await this.link!.request(words);
    if (r[0] !== "OK") throw replyError(r);
    return r.slice(1);
  }

  private async changeMap(args: string[]): Promise<string> {
    if (args.length !== 1 || !args[0]) throw new CommandError("Usage: panel.changeMap <map>[/<gamemode>]");
    this.game ??= (await this.run(["version"]))[0] ?? "";
    const wanted = args[0];
    if (this.game === "BFBC2") {
      // The level code carries the mode, e.g. levels/mp_012gr.
      const list = await this.run(["mapList.list"]);
      let index = list.findIndex((m) => same(m, wanted));
      const added = index < 0;
      if (added) {
        await this.run(["mapList.append", wanted]);
        index = list.length;
      }
      await this.run(["mapList.nextLevelIndex", String(index)]);
      await this.run(["admin.runNextRound"]);
      return switched(wanted, added);
    }
    const [map = "", mode2] = wanted.split("/", 2);
    const asked = mode2 || undefined;
    const now = parseServerInfo(await this.run(["serverInfo"]));
    const list = await allPages(async (offset) => parseMapPage(await this.run(["mapList.list", String(offset)])));
    const find = (mode?: string) => list.findIndex((m) => same(m.map, map) && (!mode || same(m.mode, mode)));
    let index = find(asked ?? now.mode);
    if (index < 0 && !asked) index = find();
    const added = index < 0;
    const mode = added ? (asked ?? now.mode) : list[index]!.mode;
    if (added) {
      // At the end: the positions of the current and next maps don't move.
      await this.run(["mapList.add", map, mode, String(Math.max(1, now.roundsTotal))]);
      index = list.length;
    }
    await this.run(["mapList.setNextMapIndex", String(index)]);
    await this.run(["mapList.runNextRound"]);
    return switched(`${map} (${mode})`, added);
  }

  private async ban(args: string[]): Promise<string> {
    const [type = "", id = "", minutes = "", reason = ""] = args;
    if (!["guid", "name", "ip"].includes(type) || !id || !/^\d{1,7}$/.test(minutes) || args.length > 4) {
      throw new CommandError('Usage: panel.ban guid|name|ip <id> <minutes, 0 = permanent> ["reason"]');
    }
    const time = Number(minutes) === 0 ? ["perm"] : ["seconds", String(Number(minutes) * 60)];
    // Whole characters only, within the 80 bytes the game accepts.
    let short = "";
    for (const ch of reason) {
      if (Buffer.byteLength(short + ch) > MAX_REASON) break;
      short += ch;
    }
    await this.run(["banList.add", type, id, ...time, ...(short ? [short] : [])]);
    return `Banned ${type} ${quoteWord(id)} ${time[0] === "perm" ? "permanently" : `for ${Number(minutes)} minutes`}${short === reason ? "" : `. Reason cut to ${MAX_REASON} characters: ${short}`}`;
  }
}

const switched = (map: string, added: boolean) =>
  `Switching to ${map}${added ? ". It was not in the map list, so it was added at the end (mapList.save keeps it after a restart)" : ""}`;

// ---------------------------------------------------------------- public status

/** serverInfo, version and listPlayers, which the server answers without a password. */
export async function queryFrostbite(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<ServerInfoResult> {
  const link = new Link(target.host, target.port, target.timeoutMs ?? 3000);
  try {
    await link.open();
    const sentAt = performance.now();
    const reply = await link.request(["serverInfo"]);
    const ping = Math.round(performance.now() - sentAt);
    if (reply[0] !== "OK") throw replyError(reply);
    const s = parseServerInfo(reply.slice(1));
    // Extras: the status is still good without them.
    const extra = async (words: string[]) => {
      const r = await link.request(words).catch(() => []);
      return r[0] === "OK" ? r.slice(1) : [];
    };
    const version = await extra(["version"]);
    const list = await extra(["listPlayers", "all"]);
    let players: A2SPlayer[] | undefined;
    try {
      players = parsePlayerBlock(list).map((p) => ({ name: clean(p.name, 64), score: p.score ?? 0, duration: 0, ...(p.ping === null ? {} : { ping: p.ping }) }));
    } catch {
      players = undefined;
    }
    return {
      info: blankInfo({
        name: s.name,
        map: s.map,
        game: s.mode ? `${target.gameName} (${s.mode})` : target.gameName,
        players: s.players,
        maxPlayers: s.maxPlayers,
        visibility: s.password ? "private" : "public",
        version: clean(version.join(" "), 64),
      }),
      ping,
      players,
    };
  } finally {
    link.close(new Error("RCON connection closed"));
  }
}

// ---------------------------------------------------------------- driver

const ask = async (exec: Exec, command: string) => {
  const text = await exec(command);
  return text === "OK" ? [] : parseReply(text);
};

export const frostbiteDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new FrostbiteClient(t),
  query: ({ host, rconPort, gameName }) => queryFrostbite({ host, port: rconPort, gameName }),
  players: async (exec) => parsePlayerBlock(await ask(exec, "admin.listPlayers all")),
  async maps(exec) {
    const [game] = await ask(exec, "version");
    if (game === "BFBC2") {
      // Only the maps of the current playlist can be loaded.
      const [playlist = ""] = await ask(exec, "admin.getPlaylist");
      if (!/^\w{1,32}$/.test(playlist)) throw new Error("Unexpected playlist name");
      return (await ask(exec, `admin.supportedMaps ${playlist}`)).filter(isMapName).slice(0, 1000);
    }
    // Battlefield 3 can't list its maps (mapList.availableMaps is broken): stock maps, plus whatever the map list has.
    const listed = await allPages(async (offset) => parseMapPage(await ask(exec, `mapList.list ${offset}`)));
    const stock = game === "BF3" ? GAMES.bf3.maps : game === "BF4" ? GAMES.bf4.maps : [];
    return [...new Set([...stock, ...listed.map((m) => m.map).filter(isMapName)])];
  },
  bans: (exec) => allPages(async (offset) => parseBanPage(await ask(exec, `banList.list ${offset}`))),
  unban(kind, value) {
    if (kind === "ip") {
      if (!net.isIPv4(value)) throw statusError("Invalid IP address");
      return [`banList.remove ip ${value}`, "banList.save"];
    }
    if (/^EA_[0-9A-Fa-f]{32}$/.test(value)) return [`banList.remove guid ${value}`, "banList.save"];
    // Soldier names may have spaces and punctuation, never a double quote.
    if (!/^[^"\u0000-\u001f\u007f]{1,64}$/.test(value)) throw statusError("Invalid player name or GUID");
    return [`banList.remove name "${value}"`, "banList.save"];
  },
};

const isMapName = (m: string) => /^[A-Za-z0-9_\-./]{1,96}$/.test(m) && !m.includes("..");
