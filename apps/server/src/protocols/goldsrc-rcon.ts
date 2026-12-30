/**
 * GoldSrc (Half-Life 1 / Counter-Strike 1.6) RCON over UDP.
 *
 *   -> FF FF FF FF "challenge rcon\n"
 *   <- FF FF FF FF "challenge rcon <number>\n"
 *   -> FF FF FF FF "rcon <number> \"<password>\" <command>\n"
 *   <- FF FF FF FF 'l' <text>         (possibly several datagrams, or split packets FE FF FF FF)
 *
 * The server never tells us the response is complete, so we stop reading once the socket has been
 * quiet for `quietMs`.
 */
import dgram from "node:dgram";
import { MAX_OUTPUT, type RconClient } from "./types.js";
import { GoldSrcSplitAssembler } from "./split.js";

const HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff]);

export interface GoldSrcRconOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  quietMs?: number;
}

export class GoldSrcRconClient implements RconClient {
  private challenge: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly timeoutMs: number;
  private readonly quietMs: number;

  constructor(private readonly opts: GoldSrcRconOptions) {
    if (/["\n\r]/.test(opts.password)) throw new Error("RCON password may not contain quotes or newlines");
    this.timeoutMs = opts.timeoutMs ?? 4000;
    this.quietMs = opts.quietMs ?? 350;
  }

  get connected(): boolean {
    return this.challenge !== null;
  }

  async connect(): Promise<void> {
    await this.fetchChallenge();
    // Verify the password with a harmless command: a wrong one answers "Bad rcon_password.".
    await this.exec("echo rcon-admin");
  }

  private async fetchChallenge(): Promise<string> {
    const replies = await this.request(Buffer.concat([HEADER, Buffer.from("challenge rcon\n")]), true);
    const text = replies.map((b) => b.subarray(4).toString("latin1")).join("");
    const m = /challenge rcon (\d+)/.exec(text);
    if (!m?.[1]) throw new Error("Server did not return an RCON challenge");
    this.challenge = m[1];
    return m[1];
  }

  exec(command: string): Promise<string> {
    if (/[\n\r]/.test(command)) return Promise.reject(new Error("Command may not contain newlines"));
    const run = () => this.execOnce(command, true);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async execOnce(command: string, retry: boolean): Promise<string> {
    const challenge = this.challenge ?? (await this.fetchChallenge());
    // UTF-8, never latin1: latin1 keeps the low byte of each character, so "\u013b" would become ";" after the text was checked.
    const payload = Buffer.concat([
      HEADER,
      Buffer.from(`rcon ${challenge} "${this.opts.password}" ${command}\n`, "utf8"),
    ]);
    const replies = await this.request(payload, false);
    const text = Buffer.concat(
      replies.map((b) => {
        // FF FF FF FF 'l' <text> NUL
        let body = b.subarray(4);
        if (body[0] === 0x6c /* l */) body = body.subarray(1);
        const nul = body.indexOf(0);
        return nul >= 0 ? body.subarray(0, nul) : body;
      }),
    ).toString("utf8");
    if (/^Bad rcon_password/m.test(text)) {
      this.challenge = null;
      throw new Error("RCON authentication failed: bad password");
    }
    if (/^Bad challenge/m.test(text)) {
      this.challenge = null;
      if (retry) return this.execOnce(command, false);
      throw new Error("RCON challenge rejected");
    }
    if (/^You have been banned from this server/m.test(text)) {
      throw new Error("This IP is banned from RCON on the server (too many failed attempts)");
    }
    return text;
  }

  /** Sends one datagram and collects replies until the socket is quiet. */
  private request(payload: Buffer, firstOnly: boolean): Promise<Buffer[]> {
    return new Promise<Buffer[]>((resolve, reject) => {
      const sock = dgram.createSocket(this.opts.host.includes(":") ? "udp6" : "udp4");
      const assembler = new GoldSrcSplitAssembler();
      const replies: Buffer[] = [];
      let size = 0;
      let quiet: NodeJS.Timeout | undefined;
      const done = (err?: Error) => {
        clearTimeout(overall);
        if (quiet) clearTimeout(quiet);
        sock.close();
        if (err) reject(err);
        else resolve(replies);
      };
      const overall = setTimeout(() => {
        if (replies.length > 0) done();
        else done(new Error("No response from server (timeout)"));
      }, this.timeoutMs);
      sock.on("error", (e) => done(e));
      sock.on("message", (msg) => {
        const whole = assembler.push(msg);
        if (!whole) return;
        replies.push(whole);
        size += whole.length;
        if (firstOnly || size > MAX_OUTPUT) return done();
        if (quiet) clearTimeout(quiet);
        quiet = setTimeout(() => done(), this.quietMs);
      });
      sock.send(payload, this.opts.port, this.opts.host, (err) => {
        if (err) done(err);
      });
    });
  }

  close(): void {
    this.challenge = null;
  }
}
