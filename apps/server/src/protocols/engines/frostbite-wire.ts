/**
 * Wire format of the Frostbite remote administration protocol (Battlefield: Bad Company 2, 3 and 4),
 * written from DICE's "PC Server Remote Administration Protocol" documents.
 *
 *   packet: uint32 sequence, uint32 total size, uint32 word count, words        (little-endian)
 *   word:   uint32 length without the terminator, bytes, one NUL
 *
 * Sequence: bit 30 = response, bits 0-29 = number. Bit 31 = the exchange was started by the server. (The
 * documents print bit 31 the other way round; DICE's own CommandConsole.py and every known tool use this.)
 */
export const HEADER = 12;
/** The documents limit packets to 16384 bytes. */
export const MAX_SENT = 16384;
/** Read more than that: 100 bans with long reasons don't fit in 16384 bytes. */
export const MAX_RECEIVED = 128 * 1024;

const FROM_SERVER = 0x80000000;
const RESPONSE = 0x40000000;
export const SEQUENCE_MASK = 0x3fffffff;

export interface FrostbitePacket {
  fromServer: boolean;
  response: boolean;
  sequence: number;
  words: string[];
}

/** Words are length-prefixed UTF-8, so no text can turn into another word or command. */
export function encodeFrostbite(p: FrostbitePacket): Buffer {
  const parts: Buffer[] = [Buffer.alloc(HEADER)];
  let size = HEADER;
  for (const word of p.words) {
    if (word.includes("\0")) throw new Error("Command may not contain NUL characters");
    const text = Buffer.from(word, "utf8");
    const length = Buffer.alloc(4);
    length.writeUInt32LE(text.length, 0);
    parts.push(length, text, Buffer.alloc(1));
    size += text.length + 5;
  }
  if (size > MAX_SENT) throw new Error("Command too long");
  const head = parts[0]!;
  head.writeUInt32LE(((p.sequence & SEQUENCE_MASK) + (p.fromServer ? FROM_SERVER : 0) + (p.response ? RESPONSE : 0)) >>> 0, 0);
  head.writeUInt32LE(size, 4);
  head.writeUInt32LE(p.words.length, 8);
  return Buffer.concat(parts, size);
}

/** Splits the TCP stream into packets. Throws on anything that breaks the format: the stream can't be trusted after that. */
export class FrostbiteDecoder {
  private buf: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): FrostbitePacket[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out: FrostbitePacket[] = [];
    while (this.buf.length >= HEADER) {
      const size = this.buf.readUInt32LE(4);
      if (size < HEADER || size > MAX_RECEIVED) throw new Error("Malformed RCON packet (bad size)");
      if (this.buf.length < size) break;
      out.push(decodeFrostbite(this.buf.subarray(0, size)));
      this.buf = this.buf.subarray(size);
    }
    return out;
  }
}

function decodeFrostbite(b: Buffer): FrostbitePacket {
  const head = b.readUInt32LE(0);
  const count = b.readUInt32LE(8);
  if (count > (b.length - HEADER) / 5) throw new Error("Malformed RCON packet (bad word count)");
  const words: string[] = [];
  let at = HEADER;
  for (let i = 0; i < count; i++) {
    if (at + 5 > b.length) throw new Error("Malformed RCON packet (cut word)");
    const end = at + 4 + b.readUInt32LE(at);
    if (end >= b.length || b[end] !== 0) throw new Error("Malformed RCON packet (bad word length)");
    words.push(b.toString("utf8", at + 4, end));
    at = end + 1;
  }
  return { fromServer: head >= FROM_SERVER, response: (head & RESPONSE) !== 0, sequence: head & SEQUENCE_MASK, words };
}

/**
 * Splits a typed console line into words. Double quotes group words and are removed. There is no escape
 * character: a backslash is plain text, so a name or reason ending with one can't swallow the closing quote,
 * and what is sent is always the typed line without its quotes (console-policy.ts relies on that).
 */
export function splitWords(line: string): string[] {
  if (/[\r\n\0]/.test(line)) throw new Error("Command may not contain newlines or NUL characters");
  const words: string[] = [];
  let word: string | null = null;
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted;
      word ??= "";
    } else if (!quoted && (ch === " " || ch === "\t")) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? "") + ch;
  }
  if (quoted) throw new Error('Missing closing " in the command');
  if (word !== null) words.push(word);
  return words;
}

/** Makes a word readable and unambiguous in console output: quoted when it is empty or has spaces, quotes or control characters. */
export function quoteWord(word: string): string {
  if (/^[^\s"\\\u0000-\u001f\u007f-\u009f]+$/.test(word)) return word;
  // No raw quote inside, so parseReply stays simple and redactSecrets can't unbalance the line.
  return `"${word.replace(/["\\\u0000-\u001f\u007f-\u009f]/g, (c) => (c === "\\" ? "\\\\" : c === "\n" ? "\\n" : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`))}"`;
}

/** Reads back the words of a reply printed by `formatReply`. */
export function parseReply(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/"([^"]*)"|(\S+)/g)) {
    out.push(m[2] ?? m[1]!.replace(/\\(?:u([0-9a-f]{4})|(.))/g, (_, hex?: string, c?: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : c === "n" ? "\n" : (c ?? ""))));
  }
  return out;
}

export const toInt = (s: string | undefined): number | null => (s !== undefined && /^-?\d{1,10}$/.test(s) ? Number(s) : null);

/** Prints the words of a reply (without "OK") as text, in rows for the lists. */
export function formatReply(command: string, words: string[]): string {
  if (!words.length) return "OK";
  const rows = (from: number, width: number, head: string[]) => {
    const lines = head;
    for (let i = from; i < words.length; i += width) lines.push(words.slice(i, i + width).map(quoteWord).join(" "));
    return lines.join("\n");
  };
  const first = toInt(words[0]);
  switch (command.toLowerCase()) {
    case "listplayers":
    case "admin.listplayers":
      // <n> <n column names> <player count> <values>
      if (first !== null && first > 0 && first <= 64 && words.length > first + 1) {
        return rows(first + 2, first, [words[0]!, words.slice(1, first + 1).map(quoteWord).join(" "), quoteWord(words[first + 1]!)]);
      }
      break;
    case "banlist.list":
      // Bad Company 2 starts with the number of bans.
      return first === null ? rows(0, 6, []) : rows(1, 5, [words[0]!]);
    case "maplist.list": {
      const width = toInt(words[1]);
      if (first !== null && width !== null && width > 0) return rows(2, width, [`${words[0]} ${words[1]}`]);
      break;
    }
  }
  return words.length <= 4 ? words.map(quoteWord).join(" ") : rows(0, 1, []);
}
