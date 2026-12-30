/**
 * Fake Hell Let Loose server speaking RCON v2 on 127.0.0.1. Frames, status codes and JSON spellings ("iD", "mAPS",
 * "cOMBAT") follow the "Hell Let Loose - RCON V2" document and the wiki of hll_rcon_tool; players are made up.
 */
import net from "node:net";
import type { AddressInfo } from "node:net";

const MAGIC = 0xde450508;
const TOKEN = "F95C9BC14AA1D8AE8BC328BEF230DF52"; // example of the document
/** Example key of the document. */
export const KEY = Buffer.from("OlguIHEAa4arqoOcaT0GbA==", "base64");

export interface Seen {
  name: string;
  body: unknown;
  token: string;
}

const mix = (data: Buffer, key: Buffer | null): Buffer => (key ? Buffer.from(data.map((b, i) => b ^ key[i % key.length]!)) : data);

export function frame(id: number, body: Buffer, length = body.length, magic = MAGIC): Buffer {
  const h = Buffer.alloc(12);
  h.writeUInt32LE(magic, 0);
  h.writeUInt32LE(id, 4);
  h.writeUInt32LE(length, 8);
  return Buffer.concat([h, body]);
}

export class FakeHll {
  seen: Seen[] = [];
  /** Every body received, still encrypted. */
  raw: Buffer[] = [];
  logins = 0;
  sockets = new Set<net.Socket>();
  log: { timestamp: string; message: string }[] = [];
  /** Overrides the answer to a command. A function that returns null leaves it unanswered. */
  answers: Record<string, (body: Record<string, unknown>, socket: net.Socket, id: number) => { status?: number; message?: string; content?: unknown } | null> = {};
  /** Bytes sent as soon as a client connects, as servers with the old protocol do. */
  greeting: Buffer | null = null;
  /** Sends every answer in pieces of this many bytes. */
  chunk = 0;
  private server = net.createServer((s) => this.serve(s));

  constructor(private readonly password: string) {}

  async start(): Promise<number> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    return (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise((r) => this.server.close(r));
  }

  names = (): string[] => this.seen.map((s) => s.name);
  last = (name: string): Seen | undefined => this.seen.findLast((s) => s.name === name);

  private serve(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", () => undefined);
    if (this.greeting) return void socket.write(this.greeting);
    let key: Buffer | null = null;
    let buf: Buffer = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 12 && buf.length >= 12 + buf.readUInt32LE(8)) {
        const length = buf.readUInt32LE(8);
        const id = buf.readUInt32LE(4);
        const body = buf.subarray(12, 12 + length);
        buf = buf.subarray(12 + length);
        this.raw.push(Buffer.from(body));
        const req = JSON.parse(mix(body, key).toString("utf8")) as { authToken: string; version: number; name: string; contentBody: string };
        const answer = this.answer(req, socket, id);
        if (!answer) continue;
        const json = { statusCode: answer.status ?? 200, statusMessage: answer.message ?? "Successfully performed request.", version: req.version, name: req.name, contentBody: typeof answer.content === "string" ? answer.content : answer.content === undefined ? "" : JSON.stringify(answer.content) };
        const out = frame(id, mix(Buffer.from(JSON.stringify(json), "utf8"), key));
        if (this.chunk) for (let i = 0; i < out.length; i += this.chunk) socket.write(out.subarray(i, i + this.chunk));
        else socket.write(out);
        if (req.name === "ServerConnect") key = KEY;
      }
    });
  }

  private answer(req: { authToken: string; name: string; contentBody: string }, socket: net.Socket, id: number) {
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(req.contentBody) as Record<string, unknown>;
    } catch {
      /* plain text */
    }
    this.seen.push({ name: req.name, body: Object.keys(body).length ? body : req.contentBody, token: req.authToken });
    const custom = this.answers[req.name];
    if (custom) return custom(body, socket, id);
    switch (req.name) {
      case "ServerConnect":
        return { content: KEY.toString("base64") };
      case "Login":
        this.logins++;
        return req.contentBody === this.password ? { content: TOKEN } : { status: 401, message: "Unauthorized" };
    }
    if (req.authToken !== TOKEN) return { status: 401, message: "Unauthorized" };
    switch (req.name) {
      case "GetServerInformation":
        return { content: this.information(String(body.Name)) };
      case "GetClientReferenceData":
        return { content: { name: req.contentBody, text: "", description: "", dialogueParameters: [{ type: "Combo", name: "Map Name", iD: "MapName", displayMember: "Foy,Utah", valueMember: "foy_warfare,utahbeach_warfare,PHL_L_1944_Warfare,bad map,../x,foy_warfare" }] } };
      case "GetAdminLog":
        return { content: { entries: this.log } };
      case "GetTemporaryBans":
        return { content: { banList: [{ userId: "76561190000000003", userName: "", timeOfBanning: new Date(Date.now() - 3_600_000).toISOString(), durationHours: 3, banReason: "x", adminName: "RCON" }] } };
      case "GetPermanentBans":
        return { content: { banList: [{ userId: "0123456789abcdef0123456789abcdef", userName: "Zoé", timeOfBanning: "2025-10-08T00:20:33.035Z", durationHours: 0, banReason: "x", adminName: "RCON" }] } };
    }
    return {};
  }

  private information(name: string): unknown {
    const base = { clanTag: "", platform: "steam", eosId: "", level: 42, role: 0, platoonIndex: 0, loadout: "", stats: { deaths: 1, infantryKills: 2, vehicleKills: 0, teamKills: 0, vehiclesDestroyed: 0 }, worldPosition: { x: 0, y: 0, z: 0 } };
    if (name === "players") {
      return { players: [
        { ...base, name: "Jérôme ☂", iD: "76561190000000001", team: 1, platoon: "ABLE", scoreData: { cOMBAT: 100, offense: 50, defense: 30, support: 20 } },
        { ...base, name: 'x" ; quit', iD: "0123456789abcdef0123456789abcdef", platform: "epic", team: 0, platoon: "", scoreData: { cOMBAT: 0, offense: 0, defense: 0, support: 0 } },
        { ...base, name: "Loading", iD: "76561190000000002", team: 7, platoon: "", scoreData: null },
        "junk", null, {},
      ] };
    }
    if (name === "session") return { serverName: "Démo HLL", mapName: "FOY", mapId: "foy_warfare", gameMode: "Warfare", remainingMatchTime: 300, matchTime: 5400, alliedScore: 2, axisScore: 3, playerCount: 64, maxPlayerCount: 100 };
    if (name === "serverconfig") return { serverName: "Démo HLL", buildNumber: "1", buildRevision: "1128031", supportedPlatforms: ["Steam"], passwordProtected: true };
    return {};
  }
}
