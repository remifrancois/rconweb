/**
 * The part of XML-RPC that GBXRemote 2 uses: method calls, answers and faults.
 *
 * Everything received is hostile (player names, map names, chat): no DTD, no entity except the five
 * standard ones and numeric references, and limits on size, depth and number of values.
 */

export type XmlValue = string | number | boolean | XmlValue[] | { [name: string]: XmlValue };

/** A number that must be sent as <double>, even when it has no decimals (vote ratios). */
export class Double {
  constructor(readonly value: number) {}
}
export type XmlArg = string | number | boolean | Double | XmlArg[] | { [name: string]: XmlArg };

/** Largest message accepted, the limit of Nadeo's own client. */
export const MAX_XML_BYTES = 4 * 1024 * 1024;
const MAX_DEPTH = 32;
const MAX_VALUES = 200_000;

/** Characters XML 1.0 cannot carry, even escaped. */
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\r": "&#13;" };

export function escapeXml(text: string): string {
  if (NOT_XML.test(text)) throw new Error("Control characters cannot be sent to the server");
  return text.replace(/[&<>"'\r]/g, (c) => ESCAPES[c]!);
}

function encodeValue(v: XmlArg, depth = 0): string {
  if (depth > MAX_DEPTH) throw new Error("Value nested too deeply");
  if (typeof v === "string") return `<value><string>${escapeXml(v)}</string></value>`;
  if (typeof v === "boolean") return `<value><boolean>${v ? 1 : 0}</boolean></value>`;
  if (typeof v === "number") {
    if (!Number.isInteger(v) || v < -(2 ** 31) || v > 2 ** 31 - 1) throw new Error("Whole numbers must fit in 32 bits");
    return `<value><int>${v}</int></value>`;
  }
  if (v instanceof Double) {
    if (!Number.isFinite(v.value) || Math.abs(v.value) >= 1e15) throw new Error("Number out of range");
    return `<value><double>${v.value.toFixed(6)}</double></value>`;
  }
  if (Array.isArray(v)) return `<value><array><data>${v.map((x) => encodeValue(x, depth + 1)).join("")}</data></array></value>`;
  const members = Object.entries(v).map(([k, x]) => `<member><name>${escapeXml(k)}</name>${encodeValue(x, depth + 1)}</member>`);
  return `<value><struct>${members.join("")}</struct></value>`;
}

export function encodeCall(method: string, args: XmlArg[]): Buffer {
  const params = args.map((a) => `<param>${encodeValue(a)}</param>`).join("");
  // UTF-8, never latin1: a cut character could turn into "<" after the text was escaped.
  return Buffer.from(`<?xml version="1.0" encoding="utf-8"?><methodCall><methodName>${escapeXml(method)}</methodName><params>${params}</params></methodCall>`, "utf8");
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The five standard entities and numeric references. Anything else stays as it was written. */
function unescapeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(amp|lt|gt|quot|apos));/g, (_, hex?: string, dec?: string, name?: string) => {
    if (name) return NAMED[name]!;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
    return valid ? String.fromCodePoint(code) : "\ufffd";
  });
}

export type XmlMessage =
  | { type: "answer"; value: XmlValue }
  | { type: "fault"; code: number; text: string }
  | { type: "call"; method: string; params: XmlValue[] };

const malformed = (what: string) => new Error(`The server sent malformed XML-RPC (${what})`);

const OPEN = /<([A-Za-z][A-Za-z0-9.]{0,31}) ?(\/?)>/y;

/** Reads one message, left to right. Each step moves forward, so the time is linear in the size. */
class Reader {
  private pos = 0;
  private values = 0;

  constructor(private readonly s: string) {}

  private skipSpace(): void {
    while (this.pos < this.s.length && /\s/.test(this.s[this.pos]!)) this.pos++;
  }

  private prolog(): void {
    if (this.s.charCodeAt(0) === 0xfeff) this.pos = 1;
    this.skipSpace();
    if (!this.s.startsWith("<?xml", this.pos)) return;
    const end = this.s.indexOf("?>", this.pos);
    if (end < 0) throw malformed("unfinished declaration");
    this.pos = end + 2;
  }

  /** The next opening tag, or null when the next tag closes something. Text before it must be blank. */
  private open(): { name: string; empty: boolean } | null {
    this.skipSpace();
    if (this.s.startsWith("</", this.pos)) return null;
    OPEN.lastIndex = this.pos;
    const m = OPEN.exec(this.s);
    if (!m) throw malformed(this.s.startsWith("<!", this.pos) ? "declarations are not accepted" : "tag expected");
    this.pos = OPEN.lastIndex;
    return { name: m[1]!, empty: m[2] === "/" };
  }

  private expect(name: string): boolean {
    const tag = this.open();
    if (tag?.name !== name) throw malformed(`<${name}> expected`);
    return !tag.empty;
  }

  private close(name: string): void {
    this.skipSpace();
    const tag = `</${name}>`;
    if (!this.s.startsWith(tag, this.pos)) throw malformed(`${tag} expected`);
    this.pos += tag.length;
  }

  /** Text and CDATA up to the next tag. */
  private text(): string {
    const parts: string[] = [];
    for (;;) {
      const lt = this.s.indexOf("<", this.pos);
      if (lt < 0) throw malformed("cut short");
      if (lt > this.pos) parts.push(unescapeXml(this.s.slice(this.pos, lt)));
      this.pos = lt;
      if (!this.s.startsWith("<![CDATA[", lt)) return parts.join("");
      const end = this.s.indexOf("]]>", lt + 9);
      if (end < 0) throw malformed("unfinished CDATA");
      parts.push(this.s.slice(lt + 9, end));
      this.pos = end + 3;
    }
  }

  private value(depth: number): XmlValue {
    if (depth > MAX_DEPTH) throw malformed("nested too deeply");
    if (++this.values > MAX_VALUES) throw malformed("too many values");
    if (!this.expect("value")) return "";
    // <value>text</value> without a type is a string.
    const bare = this.text();
    if (this.s.startsWith("</", this.pos)) {
      this.close("value");
      return bare;
    }
    if (bare.trim()) throw malformed("text beside a value");
    const { name, empty } = this.open()!;
    const v = this.typed(name, empty, depth);
    this.close("value");
    return v;
  }

  private typed(type: string, empty: boolean, depth: number): XmlValue {
    if (type === "array") return empty ? [] : this.array(depth);
    if (type === "struct") return empty ? emptyStruct() : this.struct(depth);
    const text = empty ? "" : this.text();
    if (!empty) this.close(type);
    switch (type) {
      case "string":
      case "dateTime.iso8601":
      case "base64":
        return text;
      case "int":
      case "i4":
      case "i8":
        if (!/^\s{0,8}[+-]?\d{1,20}\s{0,8}$/.test(text)) throw malformed("bad number");
        return Number(text);
      case "double": {
        const n = Number(text);
        if (!text.trim() || !Number.isFinite(n)) throw malformed("bad number");
        return n;
      }
      case "boolean":
        return /^\s{0,8}(1|true)\s{0,8}$/i.test(text);
      default:
        throw malformed("unknown type");
    }
  }

  private array(depth: number): XmlValue[] {
    const out: XmlValue[] = [];
    if (this.expect("data")) {
      while (this.more()) out.push(this.value(depth + 1));
      this.close("data");
    }
    this.close("array");
    return out;
  }

  private struct(depth: number): XmlValue {
    const out = emptyStruct();
    while (this.more()) {
      this.expect("member");
      let name = "";
      if (this.expect("name")) {
        name = this.text();
        this.close("name");
      }
      out[name] = this.value(depth + 1);
      this.close("member");
    }
    this.close("struct");
    return out;
  }

  /** False when the next tag closes the current element. */
  private more(): boolean {
    this.skipSpace();
    return !this.s.startsWith("</", this.pos);
  }

  message(): XmlMessage {
    this.prolog();
    const root = this.open();
    if (root?.name === "methodResponse" && !root.empty) return this.response();
    if (root?.name === "methodCall" && !root.empty) return this.call();
    throw malformed("unknown message");
  }

  private response(): XmlMessage {
    const tag = this.open();
    if (tag?.name === "fault" && !tag.empty) {
      const v = this.value(0);
      this.close("fault");
      return { type: "fault", ...(faultOf(v) ?? { code: 0, text: "unknown error" }) };
    }
    if (tag?.name !== "params") throw malformed("answer without a value");
    const [value = ""] = tag.empty ? [] : this.params();
    return { type: "answer", value };
  }

  private call(): XmlMessage {
    if (!this.expect("methodName")) throw malformed("no method name");
    const method = this.text().trim();
    this.close("methodName");
    if (!this.more()) return { type: "call", method, params: [] };
    return { type: "call", method, params: this.expect("params") ? this.params() : [] };
  }

  private params(): XmlValue[] {
    const out: XmlValue[] = [];
    while (this.more()) {
      this.expect("param");
      out.push(this.value(0));
      this.close("param");
    }
    this.close("params");
    return out;
  }
}

/** No prototype: a member named "__proto__" is only a name. */
const emptyStruct = (): { [name: string]: XmlValue } => Object.create(null) as { [name: string]: XmlValue };

export const isStruct = (v: XmlValue | undefined): v is { [name: string]: XmlValue } => typeof v === "object" && !Array.isArray(v);

/** The fault in a struct, or null. system.multicall puts them inside its answer. */
export function faultOf(v: XmlValue | undefined): { code: number; text: string } | null {
  if (!isStruct(v) || !("faultCode" in v)) return null;
  return { code: Number(v.faultCode) || 0, text: String(v.faultString ?? "") };
}

export function parseMessage(xml: Buffer): XmlMessage {
  if (xml.length > MAX_XML_BYTES) throw malformed("too large");
  return new Reader(xml.toString("utf8")).message();
}
