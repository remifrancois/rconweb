/**
 * A TrackMania dedicated server for tests: GBXRemote 2 framing, login, lists, faults and callbacks.
 * It reads the calls with its own small decoder, so a wrong encoding does not go unnoticed.
 * Layout and method names: wiki.trackmania.io (gbxremote-protocol, Methods, Callbacks) and gamers.org/tmf/docs.
 */
import net from "node:net";

export type V = string | number | boolean | V[] | { [k: string]: V };
export class Fault {
  constructor(readonly text: string, readonly code = -1000) {}
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function xmlValue(v: V): string {
  if (typeof v === "string") return `<value><string>${esc(v)}</string></value>`;
  if (typeof v === "boolean") return `<value><boolean>${v ? 1 : 0}</boolean></value>`;
  if (typeof v === "number") return Number.isInteger(v) ? `<value><i4>${v}</i4></value>` : `<value><double>${v}</double></value>`;
  if (Array.isArray(v)) return `<value><array><data>\n${v.map(xmlValue).join("\n")}\n</data></array></value>`;
  return `<value><struct>\n${Object.entries(v).map(([k, x]) => `<member><name>${esc(k)}</name>${xmlValue(x)}</member>`).join("\n")}\n</struct></value>`;
}
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
export const answerXml = (v: V) => `${HEAD}<methodResponse>\n<params>\n<param>${xmlValue(v)}</param>\n</params>\n</methodResponse>`;
export const faultXml = (f: Fault) => `${HEAD}<methodResponse>\n<fault>${xmlValue({ faultCode: f.code, faultString: f.text })}</fault>\n</methodResponse>`;
export const callXml = (method: string, params: V[]) =>
  `${HEAD}<methodCall>\n<methodName>${method}</methodName>\n<params>\n${params.map((p) => `<param>${xmlValue(p)}</param>`).join("\n")}\n</params>\n</methodCall>`;

export function frame(handle: number, body: string | Buffer, size?: number): Buffer {
  const data = Buffer.from(body as string);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(size ?? data.length, 0);
  head.writeUInt32LE(handle, 4);
  return Buffer.concat([head, data]);
}
export const greeting = (text = "GBXRemote 2") => {
  const b = Buffer.alloc(4 + text.length, text, "latin1");
  b.writeUInt32LE(text.length, 0);
  b.write(text, 4, "latin1");
  return b;
};

function decodeCall(xml: string): { method: string; params: V[] } {
  const tokens = xml.replace(/^<\?xml[^>]*\?>/, "").match(/<[^>]*>|[^<]+/g) ?? [];
  let i = 0;
  const next = (want?: string) => {
    const t = tokens[i++];
    if (want && t !== want) throw new Error(`fake server: ${want} expected, got ${t}`);
    return t!;
  };
  const text = (end: string) => {
    const t = tokens[i] === end ? "" : next();
    next(end);
    if (/&(?!(amp|lt|gt|quot|apos|#13);)/.test(t)) throw new Error("fake server: bare &");
    return t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, "\r").replace(/&amp;/g, "&");
  };
  const value = (): V => {
    next("<value>");
    const type = next();
    let v: V;
    if (type === "<string>") v = text("</string>");
    else if (type === "<int>") v = Number(text("</int>"));
    else if (type === "<double>") v = { double: text("</double>") };
    else if (type === "<boolean>") v = text("</boolean>") === "1";
    else if (type === "<array>") {
      next("<data>");
      v = [];
      while (tokens[i] !== "</data>") v.push(value());
      next("</data>");
      next("</array>");
    } else if (type === "<struct>") {
      v = {};
      while (tokens[i] !== "</struct>") {
        next("<member>");
        next("<name>");
        const k = text("</name>");
        v[k] = value();
        next("</member>");
      }
      next("</struct>");
    } else throw new Error(`fake server: unknown type ${type}`);
    next("</value>");
    return v;
  };
  next("<methodCall>");
  next("<methodName>");
  const method = text("</methodName>");
  next("<params>");
  const params: V[] = [];
  while (tokens[i] !== "</params>") {
    next("<param>");
    params.push(value());
    next("</param>");
  }
  next("</params>");
  next("</methodCall>");
  if (i !== tokens.length) throw new Error("fake server: data after the call");
  return { method, params };
}

export interface FakePlayer {
  login: string;
  nick: string;
  id: number;
  ip?: string;
  spectator?: boolean;
  flags?: number;
}
export interface FakeMap {
  name: string;
  file: string;
  uid?: string;
}
export interface FakeGbxOptions {
  forever?: boolean;
  user?: string;
  password?: string;
  serverName?: string;
  joinPassword?: string;
  players?: FakePlayer[];
  maps?: FakeMap[];
  /** Replaces the answer of a method. A Buffer is written as it is; null closes the connection; undefined stays silent. */
  replies?: Record<string, (params: V[], handle: number) => V | Fault | Buffer | null | undefined>;
  /** Written instead of the greeting. null closes at once. */
  hello?: Buffer | null;
  /** Writes everything in pieces of this size. */
  pieces?: number;
}

export async function fakeGbxServer(o: FakeGbxOptions = {}) {
  const players = o.players ?? [];
  const maps = o.maps ?? [];
  const kind = o.forever ? "Challenge" : "Map";
  const state = { current: 0, next: 1, banned: [] as string[], black: [] as string[], saved: [] as string[] };
  /** Every call after the login, "Method(json,json)". */
  const calls: string[] = [];
  const sockets = new Set<net.Socket>();
  const listening = new Set<net.Socket>();
  let logins = 0;

  const page = (list: V[], [n, from]: V[]) => ((from as number) > 0 && (from as number) >= list.length ? new Fault("Start index out of bound.") : list.slice(from as number, (from as number) + (n as number)));
  const mapInfo = (m?: FakeMap): V | Fault => (m ? { Name: m.name, UId: m.uid ?? "uid", FileName: m.file, Author: "nadeo" } : new Fault("No map currently loaded."));
  const online = (login: V) => players.some((p) => p.login === login);

  const run = (method: string, p: V[], authed: boolean): V | Fault => {
    if (!authed && method !== "GetVersion") return new Fault("Permission denied.");
    switch (method) {
      case "GetVersion":
        return o.forever ? { Name: "TmForever", Version: "2.11.26", Build: "2011-02-21" } : { Name: "Trackmania", TitleId: "Trackmania", Version: "3.3.0", Build: "2022-06-21_18_24", ApiVersion: "2022-03-21" };
      case "SetApiVersion":
        return o.forever ? new Fault("Unknown method", -506) : true;
      case "EnableCallbacks":
        return true;
      case "GetStatus":
        return { Code: 4, Name: "Running - Play" };
      case "GetServerOptions":
        return { Name: o.serverName ?? "Fake", Comment: "", Password: o.joinPassword ?? "", CurrentMaxPlayers: 32, NextMaxPlayers: 32 };
      case "GetPlayerList":
        return page(players.map((x) => ({ Login: x.login, NickName: x.nick, PlayerId: x.id, TeamId: -1, SpectatorStatus: x.spectator ? 2551101 : 0, LadderRanking: 0, Flags: x.flags ?? 1000000 })), p);
      case "GetDetailedPlayerInfo": {
        const x = players.find((y) => y.login === p[0]);
        return x ? { Login: x.login, NickName: x.nick, PlayerId: x.id, IPAddress: x.ip ? `${x.ip}:2350` : "", Skins: [] } : new Fault("Login unknown.");
      }
      case `Get${kind}List`:
        return page(maps.map((m) => mapInfo(m) as V), p);
      case `GetCurrent${kind}Info`:
        return mapInfo(maps[state.current]);
      case `GetCurrent${kind}Index`:
        return maps.length ? state.current : -1;
      case `SetNext${kind}Index`:
        state.next = p[0] as number;
        return true;
      case `Next${kind}`:
        state.current = state.next;
        return true;
      case `Restart${kind}`:
        return true;
      case "JumpToMapIndex":
        if (o.forever) break;
        state.current = p[0] as number;
        return true;
      case "Kick":
        return online(p[0]!) ? true : new Fault("Login unknown.");
      case "Ban":
      case "BanAndBlackList":
        if (!online(p[0]!)) return new Fault("Login unknown.");
        if (method === "BanAndBlackList") {
          if (state.black.includes(p[0] as string)) return new Fault("Player already black listed.");
          state.black.push(p[0] as string);
          if (p[2] === true) state.saved = [...state.black];
        }
        state.banned.push(p[0] as string);
        return true;
      case "BlackList":
        state.black.push(p[0] as string);
        return true;
      case "UnBan":
      case "UnBlackList": {
        const key = method === "UnBan" ? "banned" : "black";
        if (!state[key].includes(p[0] as string)) return new Fault(method === "UnBan" ? "Login not banned." : "Player not black listed.");
        state[key] = state[key].filter((l) => l !== p[0]);
        return true;
      }
      case "SaveBlackList":
        state.saved = [...state.black];
        return true;
      case "GetBanList":
        return page(state.banned.map((l) => ({ Login: l, ClientName: "", IPAddress: "192.0.2.9" })), p);
      case "GetBlackList":
        return page(state.black.map((l) => ({ Login: l })), p);
      case "ChatSendServerMessage":
        return true;
    }
    return new Fault(`Unknown method`, -506);
  };

  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("error", () => undefined);
    sock.on("close", () => (sockets.delete(sock), listening.delete(sock)));
    const send = (b: Buffer) => {
      if (!o.pieces) return void sock.write(b);
      for (let i = 0; i < b.length; i += o.pieces) sock.write(b.subarray(i, i + o.pieces));
    };
    if (o.hello === null) return void sock.end();
    send(o.hello ?? greeting());
    let authed = false;
    let buf: Buffer = Buffer.alloc(0);

    const one = (method: string, params: V[], handle: number): V | Fault | Buffer | null | undefined => {
      if (method === "Authenticate") {
        logins++;
        if (params[0] !== (o.user ?? "SuperAdmin")) return new Fault("User unknown.");
        authed = params[1] === (o.password ?? "pw");
        return authed || new Fault("Password incorrect.");
      }
      calls.push(`${method}(${params.map((x) => JSON.stringify(x)).join(",")})`);
      if (method === "EnableCallbacks" && authed) listening.add(sock);
      const own = o.replies?.[method];
      return own ? own(params, handle) : run(method, params, authed);
    };

    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(0)) {
        const size = buf.readUInt32LE(0);
        const handle = buf.readUInt32LE(4);
        const { method, params } = decodeCall(buf.toString("utf8", 8, 8 + size));
        buf = buf.subarray(8 + size);
        let r: V | Fault | Buffer | null | undefined;
        if (method === "system.multicall") {
          r = (params[0] as { methodName: string; params: V[] }[]).map((c) => {
            const x = one(c.methodName, c.params, handle);
            return x instanceof Fault ? { faultCode: x.code, faultString: x.text } : [x as V];
          });
        } else r = one(method, params, handle);
        if (r === undefined) continue;
        if (r === null) return void sock.destroy();
        if (Buffer.isBuffer(r)) send(r);
        else send(frame(handle, r instanceof Fault ? faultXml(r) : answerXml(r)));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as net.AddressInfo).port,
    calls,
    state,
    get logins() {
      return logins;
    },
    get open() {
      return sockets.size;
    },
    /** Sends a callback to every client that asked for them. */
    push(method: string, params: V[]) {
      for (const s of listening) s.write(frame(7, callXml(method, params)));
    },
    raw(b: Buffer) {
      for (const s of listening) s.write(b);
    },
    drop() {
      for (const s of sockets) s.destroy();
    },
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}
