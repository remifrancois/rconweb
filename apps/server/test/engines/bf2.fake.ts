/** A Battlefield 2 server on 127.0.0.1: the stock remote console script, or ModManager with its bf2cc commands. */
import crypto from "node:crypto";
import net from "node:net";

export interface FakeBf2Options {
  password?: string;
  seed?: string;
  greeting?: string;
  /** Adds the bf2cc commands. */
  modManager?: boolean;
  /** Answers by command; a list is used up one by one, its last entry repeats. */
  replies?: Record<string, string | string[]>;
  raw?: Record<string, (socket: net.Socket) => void>;
}

export async function fakeBf2(opts: FakeBf2Options = {}) {
  const seed = opts.seed ?? "ABCDEFGHIJKLMNOP";
  const digest = crypto.createHash("md5").update(seed + (opts.password ?? "secret")).digest("hex");
  const commands: string[] = [];
  const received: string[] = [];
  const sockets = new Set<net.Socket>();
  const used: Record<string, number> = {};
  let connections = 0;

  const answer = (line: string): string => {
    const own = opts.replies?.[line];
    if (own !== undefined) {
      const list = Array.isArray(own) ? own : [own];
      const n = used[line] ?? 0;
      used[line] = n + 1;
      return list[Math.min(n, list.length - 1)]!;
    }
    if (line.startsWith("exec ")) return "";
    if (opts.modManager) {
      if (line === "bf2cc check") return "6.1\tr\t6.1\n";
      if (line === "bf2cc clientchatbuffer") return "\n";
      return `rcon: unknown command: '${line}'\n`;
    }
    return `unknown command: '${line.split(" ")[0]}'\n`;
  };

  const server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("close", () => sockets.delete(socket));
    let buf = "";
    let authed = false;
    socket.on("data", (chunk) => {
      received.push(chunk.toString("utf8"));
      buf += chunk.toString("utf8");
      for (let at = buf.indexOf("\n"); at >= 0; at = buf.indexOf("\n")) {
        const marked = buf.startsWith("\x02");
        const line = buf.slice(marked ? 1 : 0, at);
        buf = buf.slice(at + 1);
        if (!authed) {
          authed = line === `login ${digest}`;
          socket.write(authed ? "Authentication successful, rcon ready.\n" : "Authentication failed.\n");
          if (!authed) socket.end();
          continue;
        }
        commands.push(line);
        const raw = opts.raw?.[line];
        if (raw) raw(socket);
        else socket.write(`${answer(line)}${marked ? "\x04" : ""}`);
      }
      // The stock script drops a client whose unfinished line is over 128 bytes.
      if (buf.length > 128) socket.destroy();
    });
    const hello = opts.greeting ?? `### Battlefield 2 default RCON/admin ready.\n### Digest seed: ${seed}\n\n`;
    socket.write(hello.slice(0, 60));
    setTimeout(() => socket.writable && socket.write(hello.slice(60)), 5);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as net.AddressInfo).port,
    commands,
    received,
    get connections() {
      return connections;
    },
    get open() {
      return sockets.size;
    },
    write: (s: string) => sockets.forEach((x) => x.write(s)),
    close: async () => {
      sockets.forEach((s) => s.destroy());
      await new Promise((r) => server.close(r));
    },
  };
}
