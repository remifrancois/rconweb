/**
 * Node's WebSocket with two things it lacks: an immediate close (its own waits for ever for a server that doesn't
 * answer the closing message) and a limit on a message still being received (Node keeps it all in memory first).
 *
 * Both need the TCP socket, which only the diagnostics channel of Node's HTTP client gives. Should a future version
 * stop doing so, the WebSocket still works, without these two.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { subscribe } from "node:diagnostics_channel";
import net from "node:net";

export interface HeldSocket {
  ws: WebSocket;
  /** Call for each message received: the size limit counts from the last one. */
  received(): void;
  close(): void;
}

interface Holder {
  tcp: net.Socket | null;
}

const opening = new AsyncLocalStorage<Holder>();
let subscribed = false;

/** Throws when the URL is invalid; the error quotes it, so callers must not pass it on. */
export function openWebSocket(url: string, maxBytes: number, tooLarge: () => void): HeldSocket {
  if (!subscribed) {
    subscribed = true;
    subscribe("undici:client:sendHeaders", (m) => {
      const holder = opening.getStore();
      const { socket } = m as { socket?: unknown };
      if (holder && socket instanceof net.Socket) holder.tcp = socket;
    });
  }
  const holder: Holder = { tcp: null };
  const ws = opening.run(holder, () => new WebSocket(url));
  let bytes = 0;
  ws.addEventListener("open", () => {
    // Notices a server that vanished while nothing is sent.
    holder.tcp?.setKeepAlive(true, 30_000);
    holder.tcp?.on("data", (d: Buffer) => {
      bytes += d.length;
      if (bytes > maxBytes) tooLarge();
    });
  });
  return {
    ws,
    received: () => {
      bytes = 0;
    },
    close() {
      const waiting = (holder.tcp?.writableLength ?? 0) > 0;
      ws.close();
      if (waiting) holder.tcp?.destroy();
      else holder.tcp?.destroySoon();
    },
  };
}
