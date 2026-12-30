/**
 * The console line of a TrackMania server. The protocol has method calls, not commands, so the panel
 * defines a small strict syntax:
 *
 *   Method "text" 12 -3 0.5 true ["a", "b"]
 *
 * Text goes in double quotes and a quote inside it is doubled (""). A backslash is only a backslash, because
 * file names use it. Lower-case names (map, maps, kick, ban, unban) are helpers of the panel; they also
 * take a single word without quotes.
 */
import { MAX_OUTPUT } from "../types.js";
import { Double, isStruct, type XmlArg, type XmlValue } from "./gbx-xml.js";

const MAX_LINE = 32_768;
const MAX_ARGS = 1000;
const MAX_ARRAY_DEPTH = 4;

/** A word without quotes: accepted by the helpers, refused in method calls. */
export class Word {
  constructor(readonly text: string) {}
}

/** The line was wrong, or the server answered "no". The connection is still good. */
export class GbxRefusal extends Error {
  readonly answered = true;
}

export interface ConsoleCall {
  name: string;
  args: (XmlArg | Word)[];
}

const NAME = /^[@A-Za-z][A-Za-z0-9.]{0,63}$/;

export function parseConsole(line: string): ConsoleCall {
  if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(line)) throw new GbxRefusal("Command may not contain newlines or control characters");
  if (line.length > MAX_LINE) throw new GbxRefusal("Command too long");
  let pos = 0;
  let count = 0;
  const blank = () => line[pos] === " " || line[pos] === "\t";
  const skip = () => {
    while (blank()) pos++;
  };
  /** What may follow a value: a space, the end of the line, or "," and "]" in a list. */
  const ended = (inArray: boolean) => pos >= line.length || blank() || (inArray && (line[pos] === "," || line[pos] === "]"));

  const quoted = (): string => {
    let out = "";
    for (;;) {
      const end = line.indexOf('"', pos + 1);
      if (end < 0) throw new GbxRefusal('A quote (") is not closed');
      out += line.slice(pos + 1, end);
      pos = end + 1;
      if (line[pos] !== '"') return out;
      out += '"';
    }
  };

  const value = (depth: number): XmlArg | Word => {
    if (++count > MAX_ARGS) throw new GbxRefusal("Too many values");
    let v: XmlArg | Word;
    if (line[pos] === '"') v = quoted();
    else if (line[pos] === "[") v = array(depth);
    else {
      const start = pos;
      while (!ended(depth > 0)) pos++;
      v = literal(line.slice(start, pos));
    }
    if (!ended(depth > 0)) throw new GbxRefusal("Put a space between two values");
    return v;
  };

  const array = (depth: number): XmlArg => {
    if (depth >= MAX_ARRAY_DEPTH) throw new GbxRefusal("List nested too deeply");
    const out: XmlArg[] = [];
    pos++;
    skip();
    while (line[pos] !== "]") {
      if (pos >= line.length) throw new GbxRefusal("A list is not closed (])");
      if (out.length) {
        if (line[pos] !== ",") throw new GbxRefusal("Separate the values of a list with commas");
        pos++;
        skip();
      }
      out.push(noWord(value(depth + 1)));
      skip();
    }
    pos++;
    return out;
  };

  skip();
  const start = pos;
  while (pos < line.length && !blank()) pos++;
  const name = line.slice(start, pos);
  if (!NAME.test(name)) throw new GbxRefusal('Write a method name, then its values: Kick "login" "reason"');
  const args: (XmlArg | Word)[] = [];
  for (skip(); pos < line.length; skip()) args.push(value(0));
  return { name, args };
}

function literal(word: string): XmlArg | Word {
  if (word === "true" || word === "false") return word === "true";
  if (/^-?(0|[1-9]\d{0,9})$/.test(word)) {
    const n = Number(word);
    // More digits, or a leading zero: a login typed without quotes, not a number the server can take.
    return n >= -(2 ** 31) && n <= 2 ** 31 - 1 ? n : new Word(word);
  }
  if (/^-?\d{1,10}\.\d{1,6}$/.test(word)) return new Double(Number(word));
  return new Word(word);
}

export function noWord(v: XmlArg | Word): XmlArg {
  if (v instanceof Word) throw new GbxRefusal(`Put text in double quotes: "${v.text.slice(0, 60).replace(/"/g, "")}"`);
  return v;
}

/**
 * Removes TrackMania formatting: $f00 colours, $o $i $w and the other styles, $l[...] links. "$$" is a dollar.
 */
export function stripFormat(text: string): string {
  return text.replace(/\$(?:\$|[lhp]\[[^\]]{0,300}\]|[0-9a-f]{1,3}|[^$])?/giu, (m) => (m === "$$" ? "$" : ""));
}

/** A name or a chat line on one line, without formatting. */
export const cleanText = (v: XmlValue | undefined, max = 200): string =>
  stripFormat(String(typeof v === "object" ? "" : (v ?? "")).slice(0, 4 * max)).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").trim().slice(0, max);

/** Needed as they are to call another method. */
const RAW_FIELDS = new Set(["FileName", "UId", "Uid", "Login"]);

/** An answer as readable text: `Name: value` lines, one "- " block per list item. */
export function printValue(v: XmlValue): string {
  const lines: string[] = [];
  let size = 0;
  const put = (s: string) => {
    if (size > MAX_OUTPUT) return;
    lines.push(s);
    size += s.length + 1;
  };
  const scalar = (x: string | number | boolean, field?: string) => {
    if (typeof x !== "string") return String(x);
    return (field && RAW_FIELDS.has(field) ? x : stripFormat(x)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ");
  };
  const walk = (x: XmlValue, first: string, rest: string) => {
    if (Array.isArray(x)) {
      if (!x.length) put(`${first}(empty list)`);
      x.forEach((item, i) => walk(item, `${i ? rest : first}- `, `${rest}  `));
    } else if (isStruct(x)) {
      const entries = Object.entries(x);
      if (!entries.length) put(`${first}(empty)`);
      entries.forEach(([k, item], i) => {
        const lead = `${i ? rest : first}${k}:`;
        if (typeof item !== "object") return put(`${lead} ${scalar(item, k)}`);
        put(lead);
        walk(item, `${rest}  `, `${rest}  `);
      });
    } else put(`${first}${scalar(x)}`);
  };
  walk(v, "", "");
  return lines.join("\n").slice(0, MAX_OUTPUT);
}
