import dgram from "node:dgram";
import { pbDigest, pbKeyStream, pbXor } from "../../src/protocols/engines/punkbuster-crypt.js";

export const PB_GUID = "0123456789abcdef0123456789abcdef";

export interface FakePunkbusterOptions {
  user?: string;
  password?: string;
  /** False: the profile only streams (type 0). */
  commands?: boolean;
  replies?: Record<string, string[]>;
}

/** Speaks PunkBuster UCON on a local port: challenge, proof, one datagram per line, answers to the stated address. */
export async function fakePunkbusterServer(o: FakePunkbusterOptions = {}) {
  const sock = dgram.createSocket("udp4");
  const password = Buffer.from(o.password ?? "pw");
  const key = pbKeyStream(password);
  const challenge = Buffer.from("aad5098f", "hex");
  const state = { packets: 0, commands: [] as string[], silent: false, proven: 0, addresses: new Set<string>() };
  let session: { id: Buffer; ip: string; port: number } | null = null;

  const raw = (b: Buffer) => session && sock.send(b, session.port, session.ip);
  const text = (b: Buffer) => session && raw(Buffer.concat([session.id, challenge, pbXor(b, key)]));
  const line = (s: string) => text(Buffer.concat([Buffer.from(s, "utf8"), Buffer.from([0])]));

  sock.on("message", (msg) => {
    if (msg.toString("latin1", 0, 8) !== "\xff\xff\xff\xffPB_U") return;
    state.packets++;
    const a = msg.indexOf(0x3b, 32);
    const b = msg.indexOf(0x3b, a + 1);
    const address = msg.toString("utf8", 32, a);
    if (state.silent || a < 0 || b < 0 || msg.toString("utf8", a + 1, b) !== (o.user ?? "admin")) return;
    state.addresses.add(address);
    const [ip = "", port = ""] = address.split(":");
    session = { id: Buffer.from(msg.subarray(8, 12)), ip, port: Number(port) };
    if (msg.readUInt32BE(12) === 0) return void text(Buffer.from([0]));
    if (!msg.subarray(16, 32).equals(pbXor(pbDigest(password, challenge.readUInt32BE(0)), key))) return;
    state.proven++;
    const body = msg.subarray(b + 1);
    if (body.length === 1 && body[0] === 0) return;
    const command = pbXor(body, key).toString("utf8").replace(/\0$/, "");
    state.commands.push(command);
    if (o.commands === false) return;
    line(`PBSV: PB UCON "${o.user ?? "admin"}"@${address} [${command}]`);
    for (const l of o.replies?.[command] ?? []) line(l);
  });
  await new Promise<void>((r) => sock.bind(0, "127.0.0.1", r));
  return { port: sock.address().port, state, raw, text, line, close: () => new Promise<void>((r) => sock.close(() => r())) };
}
