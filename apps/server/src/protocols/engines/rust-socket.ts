/** One WebSocket to a game server, with a size limit and an end that doesn't depend on the server. */
import { WebSocket } from "ws";

/** Time left for the server to answer the closing message. */
const CLOSE_MS = 250;

export interface GameSocket {
  readonly open: boolean;
  send(text: string): void;
  close(): void;
}

export interface GameSocketEvents {
  open(): void;
  /** null for binary data. */
  message(text: string | null): void;
  tooLarge(): void;
  /** Once, also when the connection never opened. `unreachable`: nothing accepted the connection. */
  close(unreachable: boolean): void;
}

/** Throws when the URL is invalid; the error quotes it, so callers must not pass it on. */
export function openWebSocket(url: string, maxBytes: number, on: GameSocketEvents): GameSocket {
  const ws = new WebSocket(url, { maxPayload: maxBytes, perMessageDeflate: false });
  let unreachable = false;
  ws.on("open", () => {
    on.open();
  });
  ws.on("message", (data: Buffer, isBinary: boolean) => on.message(isBinary ? null : data.toString("utf8")));
  // "close" always follows.
  ws.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH") on.tooLarge();
    // Set for errors of connect() and of the name lookup, not when a server hangs up.
    else if (e.syscall === "connect" || e.syscall === "getaddrinfo" || e instanceof AggregateError) unreachable = true;
  });
  ws.on("close", () => on.close(unreachable));
  return {
    get open() {
      return ws.readyState === WebSocket.OPEN;
    },
    send: (text) => ws.send(text),
    close() {
      if (ws.readyState !== WebSocket.OPEN) return ws.terminate();
      ws.close();
      setTimeout(() => ws.terminate(), CLOSE_MS).unref();
    },
  };
}
