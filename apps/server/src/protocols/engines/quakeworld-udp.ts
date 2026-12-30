/**
 * What the QuakeWorld, id Tech 4 and Medal of Honor drivers share: one request datagram out, one or more
 * datagrams back, no request id and no end marker.
 */
import dgram from "node:dgram";
import { MAX_OUTPUT, type RconClient } from "../types.js";

const MAX_DATAGRAMS = 4096;
/** These servers copy the whole line into 1024-byte buffers, some without checking the length. */
const MAX_PACKET = 1000;

/**
 * These engines read single-byte text, so UTF-8 would arrive as garbage. Accented letters lose their accent and
 * anything else becomes "?". Only A-Z may come out of the decomposition: some symbols decompose to ";" or "`".
 */
export function foldAscii(text: string): string {
  let out = "";
  for (const ch of text) {
    if (ch.charCodeAt(0) < 0x80) {
      out += ch;
      continue;
    }
    const base = ch.normalize("NFD").replace(/\p{M}+/gu, "");
    out += base === "" ? "" : /^[A-Za-z]+$/.test(base) ? base : "?";
  }
  return out;
}

export interface AskOptions<T> {
  host: string;
  port: number;
  packet: Buffer;
  /** Content of a reply, or null for a datagram to ignore. May throw to refuse the answer. */
  read: (msg: Buffer) => { value: T; size: number } | null;
  timeoutMs: number;
  /** Wait this long after each datagram for another one. 0 = the first one is the whole answer. */
  quietMs: number;
  timeoutText: string;
  signal?: AbortSignal;
}

/** Sends one datagram and collects the answers. A fresh socket each time, so a late reply can't join the next answer. */
export function ask<T>(o: AskOptions<T>): Promise<{ parts: T[]; ping: number }> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new Error("RCON connection closed"));
    const sock = dgram.createSocket(o.host.includes(":") ? "udp6" : "udp4");
    const parts: T[] = [];
    let size = 0;
    let sentAt = 0;
    let ping = 0;
    let quiet: NodeJS.Timeout | undefined;
    let over = false;
    const end = (err: Error | null) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearTimeout(quiet);
      o.signal?.removeEventListener("abort", onAbort);
      sock.close();
      if (err) reject(err);
      else resolve({ parts, ping });
    };
    const onAbort = () => end(new Error("RCON connection closed"));
    const timer = setTimeout(() => end(parts.length ? null : new Error(o.timeoutText)), o.timeoutMs);
    o.signal?.addEventListener("abort", onAbort, { once: true });
    sock.on("error", (e) => end(e));
    sock.on("message", (msg) => {
      if (over) return;
      let part: { value: T; size: number } | null;
      try {
        part = o.read(msg);
      } catch (e) {
        return end(e as Error);
      }
      if (!part) return;
      if (!parts.length) ping = Math.round(performance.now() - sentAt);
      parts.push(part.value);
      size += part.size;
      if (o.quietMs <= 0 || size > MAX_OUTPUT || parts.length >= MAX_DATAGRAMS) return end(null);
      clearTimeout(quiet);
      quiet = setTimeout(() => end(null), o.quietMs);
    });
    // Connected: the system drops datagrams from any other address, and reports a closed port at once.
    sock.connect(o.port, o.host, (err?: Error) => {
      if (over) return;
      if (err) return end(err);
      sentAt = performance.now();
      sock.send(o.packet, (e) => {
        if (e) end(e);
      });
    });
  });
}

export interface UdpRconOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** Stop reading this long after the last datagram. */
  quietMs?: number;
  /** Shortest time between two commands: these servers drop or refuse requests that come too fast. */
  gapMs?: number;
}

/** RCON without a session: nothing to open, one command at a time. */
export abstract class UdpRconClient implements RconClient {
  private queue: Promise<unknown> = Promise.resolve();
  private lastSent = 0;
  private readonly closing = new AbortController();
  protected readonly timeoutMs: number;
  protected readonly quietMs: number;
  private readonly gapMs: number;

  constructor(protected readonly opts: UdpRconOptions, defaultGapMs: number) {
    if (opts.password === "" || /[^\x20-\x7e]/.test(opts.password)) throw new Error("The RCON password of this game may only contain plain ASCII characters");
    this.timeoutMs = opts.timeoutMs ?? 4000;
    this.quietMs = opts.quietMs ?? 300;
    this.gapMs = opts.gapMs ?? defaultGapMs;
  }

  /** Sends one command, already checked and reduced to printable ASCII. */
  protected abstract run(command: string): Promise<string>;

  get connected(): boolean {
    return !this.closing.signal.aborted;
  }

  async connect(): Promise<void> {
    /* UDP: nothing to open. */
  }

  exec(command: string): Promise<string> {
    if (/[\r\n\u0000]/.test(command)) return Promise.reject(new Error("Command may not contain newlines"));
    const clean = foldAscii(command).replace(/[\x00-\x1f\x7f]/g, " ").trim();
    if (!clean) return Promise.reject(new Error("Empty command"));
    const run = async () => {
      const wait = this.lastSent + this.gapMs - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await this.run(clean);
      } finally {
        this.lastSent = performance.now();
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  protected async request<T>(packet: Buffer, read: AskOptions<T>["read"], quietMs = this.quietMs): Promise<T[]> {
    if (packet.length > MAX_PACKET) throw new Error("Command too long");
    const { host, port } = this.opts;
    const r = await ask({ host, port, packet, read, timeoutMs: this.timeoutMs, quietMs, timeoutText: "RCON timed out (no reply from the server)", signal: this.closing.signal });
    return r.parts;
  }

  close(): void {
    this.closing.abort();
  }
}

/** Refuses a password the server would split or cut when it reads the line. */
export function assertOneWord(password: string): void {
  if (/[\s"]|\/\/|\/\*/.test(password)) throw new Error("The RCON password of this game may not contain spaces, quotes, // or /*");
}

export const isIpv4 = (s: string): boolean => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(s);

/** `ip` or `ip/bits`, checked before it goes in a command. */
export function assertIpRange(value: string): string {
  const [ip, bits, more] = value.split("/");
  if (more !== undefined || !isIpv4(ip ?? "") || (bits !== undefined && !/^(3[0-2]|[12]?\d)$/.test(bits))) {
    throw Object.assign(new Error("This server only bans IPv4 addresses"), { statusCode: 400 });
  }
  return value;
}

/** Lines of a console answer, with limits so hostile output stays cheap to parse. */
export const outputLines = (output: string): string[] => output.split(/\r?\n/, 2000).filter((l) => l.length <= 300);
