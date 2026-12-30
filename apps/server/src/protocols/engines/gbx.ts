/**
 * TrackMania dedicated servers: GBXRemote 2, XML-RPC over TCP. TrackMania Forever, ManiaPlanet and
 * Trackmania (2020) speak it.
 *
 *   <- uint32 11, "GBXRemote 2"                  greeting
 *   -> uint32 size, uint32 handle, <methodCall>  handles start at 0x80000000
 *   <- uint32 size, uint32 handle, <methodResponse>  same handle as the call
 *   <- uint32 size, uint32 handle, <methodCall>  callback: handle below 0x80000000
 *
 * Integers are little-endian. The login is a method call, Authenticate(user, password), in clear text.
 */
import net from "node:net";
import type { BanEntry, Player } from "@rcon/shared";
import { blankInfo, blankPlayer, type Exec, type ProtocolDriver, type RconClient, type RconTarget, type ServerInfoResult, type StreamEvent } from "../types.js";
import { GbxRefusal, Word, cleanText, noWord, parseConsole, printValue, stripFormat } from "./gbx-console.js";
import { CallbackReader, panelId } from "./gbx-events.js";
import { MAX_XML_BYTES, encodeCall, faultOf, isStruct, parseMessage, type XmlArg, type XmlMessage, type XmlValue } from "./gbx-xml.js";

const GREETING = "GBXRemote 2";
const FIRST_HANDLE = 0x80000000;
const LAST_HANDLE = 0xffffffff;
/** Used when a ManiaPlanet server does not say which API version it has. */
const DEFAULT_API = "2013-04-16";
const PAGE = 100;
const MAX_LIST = 5000;
/** Player details are large (skins, avatar): a few per request. */
const DETAILS = 20;

/** The server answered a call with a fault. */
export class GbxFault extends GbxRefusal {
  constructor(method: string, readonly code: number, readonly text: string) {
    const why = cleanText(text, 300) || "unknown error";
    super(`The server refused ${method}: ${why}${/permission denied/i.test(why) ? " The login used by the panel does not have this right." : ""}`);
  }
}

export interface GbxOptions extends RconTarget {
  timeoutMs?: number;
}

interface Pending {
  resolve(v: XmlValue): void;
  reject(e: Error): void;
  method: string;
}

type Call = [method: string, ...args: XmlArg[]];

export class GbxClient implements RconClient {
  private socket: net.Socket | null = null;
  private ready = false;
  private closed = false;
  private connecting: Promise<void> | null = null;
  private chunks: Buffer[] = [];
  private received = 0;
  private greeted: ((e: Error | null) => void) | null = null;
  private handle = FIRST_HANDLE;
  private readonly pending = new Map<number, Pending>();
  private forever = false;
  private on: ((e: StreamEvent) => void) | null = null;
  private callbacksOn = false;
  private callbacks = new CallbackReader();
  private readonly timeoutMs: number;
  private readonly user: string;

  constructor(private readonly opts: GbxOptions) {
    this.user = opts.user || "SuperAdmin";
    if (/[\u0000-\u001f\u007f]/.test(opts.password + this.user)) throw new Error("The user name and password may not contain control characters");
    this.timeoutMs = opts.timeoutMs ?? 8000;
  }

  get connected(): boolean {
    return this.ready && this.socket !== null && !this.socket.destroyed;
  }

  // ---------------------------------------------------------------- connection

  connect(): Promise<void> {
    if (this.closed) return Promise.reject(new Error("RCON connection closed"));
    if (this.connected) return Promise.resolve();
    this.connecting ??= this.open().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async open(): Promise<void> {
    try {
      await this.greet();
      await this.login();
      const version = (await this.call("GetVersion").catch(ignoreFault)) ?? "";
      const v = isStruct(version) ? version : {};
      // "TmForever". Older games have no API versions either.
      this.forever = typeof v.Name === "string" ? /^tm/i.test(v.Name) : !v.ApiVersion;
      if (!this.forever) {
        const api = typeof v.ApiVersion === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.ApiVersion) ? v.ApiVersion : DEFAULT_API;
        await this.call("SetApiVersion", api).catch(ignoreFault);
      }
      // Still followed after a lost connection.
      if (this.on) await this.enableCallbacks();
      if (!this.socket) throw new Error("RCON connection closed");
      this.ready = true;
    } catch (e) {
      this.teardown(e as Error);
      throw e;
    }
  }

  private greet(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host: this.opts.host, port: this.opts.port });
      this.socket = socket;
      this.chunks = [];
      this.received = 0;
      this.callbacksOn = false;
      socket.setNoDelay(true);
      // Notices a server that disappeared while the panel only listens.
      socket.setKeepAlive(true, 30_000);
      const timer = setTimeout(() => this.teardown(new Error("RCON connection timed out")), this.timeoutMs);
      this.greeted = (e) => {
        this.greeted = null;
        clearTimeout(timer);
        if (e) reject(e);
        else resolve();
      };
      socket.on("error", (e) => this.lost(socket, e));
      socket.on("close", () =>
        this.lost(socket, new Error(this.greeted ? "The server closed the connection: check <xmlrpc_allowremote> in its configuration" : "RCON connection closed")));
      socket.on("data", (chunk) => {
        if (this.socket !== socket) return;
        try {
          this.receive(chunk);
        } catch (e) {
          this.teardown(e as Error);
        }
      });
    });
  }

  private async login(): Promise<void> {
    let ok: XmlValue = false;
    let why = "bad password";
    try {
      ok = await this.call("Authenticate", this.user, this.opts.password);
    } catch (e) {
      if (!(e instanceof GbxFault)) throw e;
      if (/user unknown/i.test(e.text)) why = "unknown user name";
    }
    if (ok !== true) throw new Error(`RCON authentication failed: ${why}`);
  }

  private lost(socket: net.Socket, e: Error): void {
    if (this.socket === socket) this.teardown(e);
  }

  private teardown(e: Error): void {
    const s = this.socket;
    this.socket = null;
    this.ready = false;
    this.callbacksOn = false;
    this.chunks = [];
    this.received = 0;
    if (s && !s.destroyed) s.destroy();
    this.greeted?.(e);
    for (const p of [...this.pending.values()]) p.reject(e);
  }

  close(): void {
    this.closed = true;
    this.on = null;
    this.teardown(new Error("RCON connection closed"));
  }

  // ---------------------------------------------------------------- messages

  /** Takes `n` bytes from what was received, or null when they are not all there. */
  private take(n: number, keep = false): Buffer | null {
    if (this.received < n) return null;
    let head = this.chunks[0] ?? Buffer.alloc(0);
    if (head.length < n) {
      head = Buffer.concat(this.chunks);
      this.chunks = [head];
    }
    if (!keep) {
      this.received -= n;
      if (head.length > n) this.chunks[0] = head.subarray(n);
      else this.chunks.shift();
    }
    return head.subarray(0, n);
  }

  private receive(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.received += chunk.length;
    if (this.greeted) {
      const size = this.take(4, true);
      if (!size) return;
      if (size.readUInt32LE(0) !== GREETING.length) throw new Error("This port does not speak GBXRemote 2");
      const hello = this.take(4 + GREETING.length);
      if (!hello) return;
      if (hello.toString("latin1", 4) !== GREETING) throw new Error("This port does not speak GBXRemote 2");
      this.greeted(null);
    }
    // The length is checked before the message is waited for, so a lying one allocates nothing.
    for (let head = this.take(8, true); head; head = this.take(8, true)) {
      const size = head.readUInt32LE(0);
      const handle = head.readUInt32LE(4);
      if (size === 0 || size > MAX_XML_BYTES) throw new Error("The server sent a message with a bad size");
      const message = this.take(8 + size);
      if (!message) return;
      this.dispatch(handle, message.subarray(8));
      if (!this.socket) return;
    }
  }

  private dispatch(handle: number, xml: Buffer): void {
    if (handle < FIRST_HANDLE) return this.callback(xml);
    const p = this.pending.get(handle);
    // An answer that came after its timeout.
    if (!p) return;
    let m: XmlMessage;
    try {
      m = parseMessage(xml);
    } catch (e) {
      return p.reject(e as Error);
    }
    if (m.type === "answer") p.resolve(m.value);
    else if (m.type === "fault") p.reject(new GbxFault(p.method, m.code, m.text));
    else p.reject(new Error("The server sent a call instead of an answer"));
  }

  private callback(xml: Buffer): void {
    if (!this.on) return;
    try {
      const m = parseMessage(xml);
      const event = m.type === "call" ? this.callbacks.read(m.method, m.params) : null;
      if (event) this.on(event);
    } catch {
      // One unreadable callback: the messages after it are still fine.
    }
  }

  private call(method: string, ...args: XmlArg[]): Promise<XmlValue> {
    return new Promise<XmlValue>((resolve, reject) => {
      const socket = this.socket;
      if (!socket) return reject(new Error("RCON not connected"));
      const xml = encodeCall(method, args);
      if (xml.length > MAX_XML_BYTES - 8) return reject(new GbxRefusal("Command too long"));
      this.handle = this.handle >= LAST_HANDLE ? FIRST_HANDLE : this.handle + 1;
      const handle = this.handle;
      const done = () => {
        clearTimeout(timer);
        this.pending.delete(handle);
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`The server did not answer ${method} in time`));
      }, this.timeoutMs);
      this.pending.set(handle, {
        method,
        resolve: (v) => (done(), resolve(v)),
        reject: (e) => (done(), reject(e)),
      });
      const head = Buffer.alloc(8);
      head.writeUInt32LE(xml.length, 0);
      head.writeUInt32LE(handle, 4);
      socket.write(Buffer.concat([head, xml]));
    });
  }

  /** Several calls in one request. A call that failed gives its fault instead of a value. */
  private async multi(calls: Call[]): Promise<(XmlValue | GbxFault)[]> {
    const answer = await this.call("system.multicall", calls.map(([methodName, ...params]) => ({ methodName, params })));
    if (!Array.isArray(answer) || answer.length !== calls.length) throw new Error("The server sent an unexpected answer to system.multicall");
    return answer.map((a, i) => {
      const fault = faultOf(a);
      if (fault) return new GbxFault(calls[i]![0], fault.code, fault.text);
      return Array.isArray(a) ? (a[0] ?? "") : a;
    });
  }

  /** Reads a list page by page. */
  private async list(method: string, ...more: XmlArg[]): Promise<{ [name: string]: XmlValue }[]> {
    const out: { [name: string]: XmlValue }[] = [];
    while (out.length < MAX_LIST) {
      let page: XmlValue;
      try {
        page = await this.call(method, PAGE, out.length, ...more);
      } catch (e) {
        // How some versions say that the list ends exactly here, or is empty.
        if (e instanceof GbxFault && /out of bound|invalid index/i.test(e.text)) break;
        throw e;
      }
      if (!Array.isArray(page)) throw new Error(`The server sent an unexpected answer to ${method}`);
      out.push(...page.filter(isStruct));
      if (page.length < PAGE) break;
    }
    return out.slice(0, MAX_LIST);
  }

  // ---------------------------------------------------------------- console

  async exec(line: string): Promise<string> {
    const { name, args } = parseConsole(line);
    const helper = Object.hasOwn(HELPERS, name) ? HELPERS[name] : undefined;
    if (!helper) checkMethod(name);
    const values = helper ? [] : args.map(noWord);
    await this.connect();
    if (!helper) return printValue(await this.call(name, ...values));
    return helper(this.server, args.map((a) => (a instanceof Word ? a.text : a)));
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    this.on = on;
    await this.connect();
    if (!this.callbacksOn) await this.enableCallbacks();
  }

  private async enableCallbacks(): Promise<void> {
    await this.call("EnableCallbacks", true);
    this.callbacksOn = true;
    // Names for the chat. Without them it shows the logins.
    const players = await this.list("GetPlayerList", 1).catch(ignoreFault);
    if (Array.isArray(players)) for (const p of players) this.callbacks.learn(p);
  }

  /** What the helpers below need. */
  private readonly server: Server = {
    call: (...c) => this.call(...c),
    multi: (c) => this.multi(c),
    list: (...c) => this.list(...c),
    map: (method) => (this.forever ? method.replace("Map", "Challenge") : method),
    isForever: () => this.forever,
  };
}

/** A fault is an answer; a broken connection is not. */
function ignoreFault(e: unknown): null {
  if (e instanceof GbxFault) return null;
  throw e;
}

/** The panel's own connection depends on these; system.multicall would hide the other methods from the console rules. */
const RESERVED = new Set(["authenticate", "enablecallbacks", "setapiversion", "system.multicall"]);

function checkMethod(name: string): void {
  if (RESERVED.has(name.toLowerCase())) throw new GbxRefusal(`${name} is managed by the panel`);
  if (!/^(system\.[a-z][A-Za-z]*|[A-Z][A-Za-z0-9]*)$/.test(name)) {
    throw new GbxRefusal(`Unknown command "${name}". Methods start with a capital letter (GetStatus); the panel's own commands are map, maps, kick, ban and unban`);
  }
}

// ---------------------------------------------------------------- helpers of the panel

interface Server {
  call(...c: Call): Promise<XmlValue>;
  multi(calls: Call[]): Promise<(XmlValue | GbxFault)[]>;
  list(...c: Call): Promise<{ [name: string]: XmlValue }[]>;
  /** The method's name in this game: GetMapList is GetChallengeList on Forever. */
  map(method: string): string;
  isForever(): boolean;
}

/** Handlers of the lower-case commands. The ones that start with "@" answer the driver, see `ask`. */
const HELPERS: Record<string, (s: Server, args: XmlArg[]) => Promise<string>> = {
  map: async (s, args) => {
    const wanted = oneArg("map", args);
    const index = await findMap(s, wanted);
    if (!s.isForever()) {
      await must(s, ["JumpToMapIndex", index]);
    } else if ((await s.call("GetCurrentChallengeIndex")) === index) {
      await must(s, ["RestartChallenge"]);
    } else {
      // Forever cannot jump: choose the next one, then go to it.
      await must(s, ["SetNextChallengeIndex", index]);
      await must(s, ["NextChallenge"]);
    }
    return `Loading map ${wanted}`;
  },

  maps: async (s) => {
    const list = await s.list(s.map("GetMapList"));
    return list.map((m, i) => `${mapLabel(i, m)}   ${cleanText(m.Name)}   ${printValue({ FileName: m.FileName ?? "" })}`).join("\n") || "The map list is empty";
  },

  kick: async (s, args) => {
    const login = await findLogin(s, loginArg("kick", args));
    await must(s, ["Kick", login, textArg(args[1])]);
    return `Kicked ${login}`;
  },

  /** ban login minutes "reason": out now (ban, by address) and for good (black list, by login). */
  ban: async (s, args) => {
    const id = loginArg("ban", args);
    if (typeof args[1] !== "number") throw new GbxRefusal('Write: ban "login" 0 "reason"');
    if (args[1] !== 0) throw new GbxRefusal("TrackMania servers cannot end a ban by themselves: choose a permanent ban (0 minutes) and remove it by hand");
    const login = await findLogin(s, id);
    try {
      await must(s, ["BanAndBlackList", login, textArg(args[2]), true]);
      return `Banned ${login}, on the black list for good`;
    } catch (e) {
      if (!(e instanceof GbxFault)) throw e;
      // Already on the black list: only the kick and the address are missing.
      if (/already/i.test(e.text)) {
        await must(s, ["Ban", login, textArg(args[2])]);
        return `Banned ${login}, already on the black list`;
      }
      // Gone in the meantime.
      if (!/unknown/i.test(e.text)) throw e;
      await must(s, ["BlackList", login]);
      return `${login} is not on the server: added to the black list. ${await saveBlackList(s)}`;
    }
  },

  unban: async (s, args) => {
    const login = loginArg("unban", args);
    const answers = await s.multi([["UnBan", login], ["UnBlackList", login]]);
    const faults = answers.filter((a) => a instanceof GbxFault);
    // One of the two lists may not have the player (bans are forgotten at a restart), but a missing right leaves them banned.
    const denied = faults.find((f) => /permission denied/i.test(f.text));
    if (denied || !answers.includes(true)) throw denied ?? faults[0] ?? new GbxRefusal(`The server refused to unban ${login}`);
    return `Unbanned ${login}. ${answers[1] === true ? await saveBlackList(s) : ""}`.trim();
  },

  "@status": async (s) => {
    const started = performance.now();
    const answers = await s.multi([["GetServerOptions"], [s.map("GetCurrentMapInfo")], [s.map("GetCurrentMapIndex")], ["GetVersion"], ["GetPlayerList", 300, 0, 1]]);
    const ping = Math.round(performance.now() - started);
    if (answers[0] instanceof GbxFault) throw answers[0];
    // While a map loads, the server has no current map.
    const [options, map, index, version, players] = answers.map((a) => (a instanceof GbxFault ? "" : a));
    const o = isStruct(options) ? options : {};
    const v = isStruct(version) ? version : {};
    return pack({
      ping,
      info: {
        name: cleanText(o.Name),
        map: isStruct(map) ? mapLabel(typeof index === "number" ? index : -1, map) : "",
        players: Array.isArray(players) ? players.filter(isPlayer).length : 0,
        maxPlayers: typeof o.CurrentMaxPlayers === "number" ? o.CurrentMaxPlayers : 0,
        visibility: o.Password ? "private" : "public",
        version: [cleanText(v.Version, 40), cleanText(v.Build, 40)].filter(Boolean).join(" "),
      },
    });
  },

  "@players": async (s) => {
    const list = (await s.list("GetPlayerList", 1)).filter(isPlayer);
    const ips = new Map<string, string>();
    for (let i = 0; i < list.length; i += DETAILS) {
      const calls = list.slice(i, i + DETAILS).map((p): Call => ["GetDetailedPlayerInfo", String(p.Login)]);
      for (const d of (await s.multi(calls).catch(ignoreFault)) ?? []) {
        if (d instanceof GbxFault || !isStruct(d)) continue;
        // "192.0.2.4:2350"
        const ip = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/.exec(String(d.IPAddress ?? ""))?.[1];
        if (ip) ips.set(String(d.Login), ip);
      }
    }
    return pack(list.map((p): Player => {
      const login = String(p.Login);
      const spectator = typeof p.SpectatorStatus === "number" && p.SpectatorStatus % 10 === 1;
      return {
        ...blankPlayer(cleanText(p.NickName, 64) || cleanText(login, 64)),
        userId: typeof p.PlayerId === "number" ? p.PlayerId : null,
        steamId: panelId(login),
        ip: ips.get(login) ?? null,
        state: spectator ? "spectator" : null,
      };
    }));
  },

  "@maps": async (s) => pack((await s.list(s.map("GetMapList"))).map((m, i) => mapLabel(i, m))),

  "@bans": async (s) => {
    const banned = await s.list("GetBanList");
    const black = await s.list("GetBlackList");
    const logins = new Set([...black, ...banned].map((b) => String(b.Login ?? "")).filter((l) => LOGIN.test(l)));
    return pack([...logins].map((value): BanEntry => ({ kind: "id", value, minutes: null })));
  },
};

/** Methods that answer false did nothing. */
async function must(s: Server, call: Call): Promise<void> {
  if ((await s.call(...call)) === false) throw new GbxRefusal(`The server refused ${call[0]}`);
}

async function saveBlackList(s: Server): Promise<string> {
  try {
    // No name: the file the server already uses.
    await must(s, ["SaveBlackList", ""]);
  } catch (e) {
    if (!(e instanceof GbxRefusal)) throw e;
    // blacklist.txt is the file a server reads at start when its configuration names no other one.
    try {
      await must(s, ["SaveBlackList", "blacklist.txt"]);
    } catch (e2) {
      if (!(e2 instanceof GbxRefusal)) throw e2;
      return "The black list file could not be saved: this is lost when the server restarts.";
    }
    return "Black list saved to blacklist.txt.";
  }
  return "Black list saved.";
}

/** Letters, digits, _ . - and, on a local network, "/address:port" after the name. */
const LOGIN = /^[A-Za-z0-9_.\-@*/:]{1,128}$/;

function loginArg(command: string, args: XmlArg[]): string {
  const login = typeof args[0] === "number" ? String(args[0]) : args[0];
  if (typeof login !== "string" || !LOGIN.test(login)) throw new GbxRefusal(`Write the player's login: ${command} "login"`);
  return login;
}

const textArg = (v: XmlArg | undefined): string => (v === undefined || typeof v === "object" ? "" : String(v));

function oneArg(command: string, args: XmlArg[]): string {
  const v = args[0];
  if (args.length !== 1 || (typeof v !== "string" && typeof v !== "number") || v === "") throw new GbxRefusal(`Write: ${command} "12_Name" (see "maps")`);
  return String(v).slice(0, 200);
}

/** Turns the id the panel shows back into the server's login: they differ for logins with "/" and ":". */
async function findLogin(s: Server, id: string): Promise<string> {
  const logins = (await s.list("GetPlayerList", 1)).map((p) => String(p.Login ?? ""));
  if (logins.includes(id)) return id;
  const found = logins.filter((l) => panelId(l) === id);
  if (found.length > 1) throw new GbxRefusal(`Several players match "${id}": use the login shown by GetPlayerList 100 0 1`);
  return found[0] ?? id;
}

/** Flags has a digit per property; the 6th one marks a server (relays). */
function isPlayer(p: XmlValue): boolean {
  if (!isStruct(p) || typeof p.Login !== "string" || !p.Login) return false;
  return typeof p.Flags !== "number" || Math.floor(p.Flags / 100_000) % 10 === 0;
}

// ---------------------------------------------------------------- maps

/** A map name with only the characters the panel accepts in a map: "$f00Été n°1" -> "Ete_n_1". */
export function mapSlug(name: string): string {
  return stripFormat(name.slice(0, 400)).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_|_$/g, "").slice(0, 64);
}

/**
 * How the panel names a map: its place in the server's list, then a readable name ("12_Summer_01").
 * File names and map names have spaces, accents and colour codes, and two maps can share a name.
 */
function mapLabel(index: number, m: { [name: string]: XmlValue }): string {
  const slug = mapSlug(String(m.Name ?? "")) || mapSlug(String(m.UId ?? m.Uid ?? "")) || "map";
  return `${index >= 0 ? index : "-"}_${slug}`;
}

/** The index of "12_Name", "12" or "Name". The name decides when the list changed since the panel read it. */
async function findMap(s: Server, wanted: string): Promise<number> {
  const labels = (await s.list(s.map("GetMapList"))).map((m, i) => mapLabel(i, m).toLowerCase());
  const label = wanted.toLowerCase();
  if (labels.includes(label)) return labels.indexOf(label);
  if (/^\d{1,4}$/.test(wanted) && Number(wanted) < labels.length) return Number(wanted);
  const nameOf = (l: string) => l.replace(/^(?:-|\d{1,4})_/, "");
  const same = labels.flatMap((l, i) => (nameOf(l) === label || nameOf(l) === nameOf(label) ? [i] : []));
  if (same.length === 1) return same[0]!;
  if (same.length > 1) throw new GbxRefusal(`Several maps are called "${nameOf(wanted).slice(0, 80)}": use the number shown by "maps"`);
  throw new GbxRefusal(`"${wanted.slice(0, 80)}" is not in the server's map list. Load the list again`);
}

// ---------------------------------------------------------------- driver

/**
 * The driver only gets text from the console, and the hub blanks secrets in that text. Hexadecimal
 * keeps a player called `rcon_password "x"` from breaking the answer.
 */
const pack = (v: unknown): string => Buffer.from(JSON.stringify(v), "utf8").toString("hex");

async function ask<T>(exec: Exec, what: string): Promise<T> {
  const hex = await exec(what);
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) throw new Error("Unexpected answer from the server");
  return JSON.parse(Buffer.from(hex, "hex").toString("utf8")) as T;
}

export const gbxDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new GbxClient(t),
  async status(exec, gameName) {
    const { info, ping } = await ask<ServerInfoResult>(exec, "@status");
    return { info: blankInfo({ ...info, game: gameName }), ping };
  },
  players: (exec) => ask<Player[]>(exec, "@players"),
  maps: (exec) => ask<string[]>(exec, "@maps"),
  bans: (exec) => ask<BanEntry[]>(exec, "@bans"),
  unban(kind, value) {
    if (kind !== "id" || !LOGIN.test(value)) throw Object.assign(new Error("Invalid player login"), { statusCode: 400 });
    return [`unban "${value}"`];
  },
};
