import dgram from "node:dgram";
import { decodeBePacket, encodeBePacket } from "../../src/protocols/engines/battleye.js";

export const GUID_A = "0123456789abcdef0123456789abcdef";
export const GUID_B = "fedcba9876543210fedcba9876543210";

export interface FakeBattleyeOptions {
  password?: string;
  replies?: Record<string, string>;
  /** Replies longer than this many bytes are sent in parts, last part first. */
  partBytes?: number;
  /** Takes the reply over: return true when nothing else must be sent. */
  onCommand?: (command: string, seq: number, send: (payload: Buffer) => void) => boolean;
}

/** Speaks BattlEye RCon version 2 on a local port. */
export async function fakeBattleyeServer(o: FakeBattleyeOptions = {}) {
  const sock = dgram.createSocket("udp4");
  const commands: string[] = [];
  const acks: number[] = [];
  const state = { logins: 0, bans: [] as { value: string; time: string; reason: string }[] };
  let client: dgram.RemoteInfo | null = null;
  const raw = (b: Buffer) => client && sock.send(b, client.port, client.address);
  const send = (payload: Buffer) => raw(encodeBePacket(payload));

  const answer = (command: string): string => {
    const [name = "", ...args] = command.split(" ");
    if (name === "bans") {
      const list = (ip: boolean) => state.bans.map((b, i) => ({ ...b, i })).filter((b) => b.value.includes(".") === ip).map((b) => `${b.i}  ${b.value} ${b.time}   ${b.reason}`).join("\n");
      return `GUID Bans:\n[#] [GUID] [Minutes left] [Reason]\n----------------------------------------\n${list(false)}\n\nIP Bans:\n[#] [IP Address] [Minutes left] [Reason]\n----------------------------------------------\n${list(true)}`;
    }
    if (name === "addBan") state.bans.push({ value: args[0]!, time: args[1] === "0" ? "perm" : args[1]!, reason: args.slice(2).join(" ") });
    if (name === "removeBan") state.bans.splice(Number(args[0]), 1);
    return o.replies?.[command] ?? "";
  };

  sock.on("message", (msg, from) => {
    const p = decodeBePacket(msg);
    if (!p) return;
    client = from;
    if (p[0] === 0) {
      state.logins++;
      return send(Buffer.from([0, p.toString("utf8", 1) === (o.password ?? "pw") ? 1 : 0]));
    }
    if (p[0] === 2) return void acks.push(p[1]!);
    const seq = p[1]!;
    const command = p.toString("utf8", 2);
    commands.push(command);
    if (o.onCommand?.(command, seq, send)) return;
    const body = Buffer.from(command ? answer(command) : "", "utf8");
    const size = o.partBytes ?? 1400;
    if (body.length <= size) return send(Buffer.concat([Buffer.from([1, seq]), body]));
    const count = Math.ceil(body.length / size);
    for (let i = count - 1; i >= 0; i--) send(Buffer.concat([Buffer.from([1, seq, 0, count, i]), body.subarray(i * size, (i + 1) * size)]));
  });
  await new Promise<void>((r) => sock.bind(0, "127.0.0.1", r));
  return {
    port: sock.address().port,
    commands,
    acks,
    state,
    raw,
    send,
    message: (seq: number, text: string) => send(Buffer.concat([Buffer.from([2, seq]), Buffer.from(text, "utf8")])),
    close: () => new Promise<void>((r) => sock.close(() => r())),
  };
}
