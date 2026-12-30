/** A Battlefield 1942 server on 127.0.0.1: the remote console (TCP) and the GameSpy status (UDP), in the real wire format. */
import dgram from "node:dgram";
import net from "node:net";

export const HASH = "0123456789abcdef0123456789abcdef";

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n, 0);
  return b;
};
export const block = (strings: (string | Buffer)[]) =>
  Buffer.concat([u32(strings.length), ...strings.flatMap((s) => {
    const body = Buffer.concat([Buffer.isBuffer(s) ? s : Buffer.from(s, "utf8"), Buffer.from([0])]);
    return [u32(body.length), body];
  })]);

export interface FakeBf1942Options {
  user?: string;
  password?: string;
  /** Keys handed out, one per connection; the last one repeats. */
  keys?: Buffer[];
  /** Sent in place of the key. */
  greeting?: Buffer;
  replies?: Record<string, string>;
  /** Takes over a command: writes what it wants. */
  raw?: Record<string, (socket: net.Socket) => void>;
}

export async function fakeBf1942(opts: FakeBf1942Options = {}) {
  const user = opts.user ?? "admin";
  const password = opts.password ?? "secret";
  const keys = opts.keys ?? [Buffer.from([200, 201, 202, 203, 204, 205, 206, 207, 208, 209])];
  const commands: string[] = [];
  const sockets = new Set<net.Socket>();
  /** What each connection sent before it was accepted. */
  const logins: Buffer[] = [];
  let connections = 0;

  const server = net.createServer((socket) => {
    const n = connections++;
    const key = keys[Math.min(n, keys.length - 1)]!;
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("close", () => sockets.delete(socket));
    let buf = Buffer.alloc(0);
    let authed = false;
    logins[n] = Buffer.alloc(0);

    // Like the server: 32 bytes at most, the text ends at its first NUL.
    const field = (at: number): { text: string; next: number } | null => {
      if (buf.length < at + 4) return null;
      const len = buf.readUInt32LE(at);
      if (buf.length < at + 4 + len) return null;
      const masked = buf.subarray(at + 4, at + 4 + Math.min(len, 32));
      const end = masked.indexOf(0);
      const text = Buffer.from(masked.subarray(0, end < 0 ? undefined : end));
      for (let i = 0; i < text.length; i++) text[i] = text[i]! ^ key[i % 10]!;
      return { text: text.toString("utf8"), next: at + 4 + len };
    };

    const run = (command: string) => {
      commands.push(command);
      const raw = opts.raw?.[command];
      if (raw) return raw(socket);
      socket.write(block([opts.replies?.[command] ?? ""]));
    };

    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!authed) {
        logins[n] = Buffer.concat([logins[n]!, chunk]);
        const u = field(0);
        const p = u && field(u.next);
        if (!u || !p) return;
        buf = buf.subarray(p.next);
        authed = u.text === user && p.text === password;
        socket.write(Buffer.from([authed ? 1 : 0]));
        if (!authed) socket.end();
        return;
      }
      for (;;) {
        if (buf.length < 4) return;
        const count = buf.readUInt32LE(0);
        let at = 4;
        const strings: string[] = [];
        for (let i = 0; i < count; i++) {
          if (buf.length < at + 4) return;
          const len = buf.readUInt32LE(at);
          if (buf.length < at + 4 + len) return;
          strings.push(buf.subarray(at + 4, at + 4 + len - 1).toString("utf8"));
          at += 4 + len;
        }
        buf = buf.subarray(at);
        if (strings[0] === "ConsoleMessage 0") for (const c of strings.slice(1)) run(c);
      }
    });
    socket.write(opts.greeting ?? key);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as net.AddressInfo).port,
    commands,
    logins,
    get connections() {
      return connections;
    },
    get open() {
      return sockets.size;
    },
    push: (...strings: (string | Buffer)[]) => sockets.forEach((s) => s.write(block(strings))),
    close: async () => {
      sockets.forEach((s) => s.destroy());
      await new Promise((r) => server.close(r));
    },
  };
}

/** Answers "\status\" with the given datagrams, in the given order. */
export async function fakeUdp(answer: (request: Buffer) => Buffer[], port = 0) {
  const sock = dgram.createSocket("udp4");
  sock.on("message", (msg, from) => {
    for (const p of answer(msg)) sock.send(p, from.port, from.address);
  });
  await new Promise<void>((r) => sock.bind(port, "127.0.0.1", r));
  return { port: sock.address().port, close: () => new Promise<void>((r) => sock.close(() => r())) };
}
