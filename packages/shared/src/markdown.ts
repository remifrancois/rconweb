/**
 * A deliberately small, safe Markdown subset for rules and announcements. The result is a plain
 * tree (no HTML): renderers build elements from it, so raw HTML typed by an admin is only ever text.
 * Supported: `#`–`###` headings, paragraphs, `-`/`*` and `1.` lists, **bold**, *italic*, and
 * [links](https://…) with http, https or mailto targets (any other scheme stays plain text).
 */

export type MdInline = { t: "text"; v: string } | { t: "bold"; v: string } | { t: "italic"; v: string } | { t: "link"; v: string; href: string };

export type MdBlock = { t: "heading"; level: 1 | 2 | 3; c: MdInline[] } | { t: "p"; c: MdInline[] } | { t: "ul"; items: MdInline[][] } | { t: "ol"; items: MdInline[][] };

const MAX_CHARS = 20_000;

/** Returns a normalised URL for http(s) and mailto links, else null. */
export function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:" ? u.href : null;
  } catch {
    return null;
  }
}

export function parseInline(s: string): MdInline[] {
  const out: MdInline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  for (let i = 0; i < s.length; ) {
    if (s.startsWith("**", i)) {
      const j = s.indexOf("**", i + 2);
      if (j > i + 2) {
        flush();
        out.push({ t: "bold", v: s.slice(i + 2, j) });
        i = j + 2;
        continue;
      }
    }
    if (s[i] === "*" && s[i + 1] !== "*" && s[i + 1] !== " ") {
      const j = s.indexOf("*", i + 1);
      if (j > i + 1 && s[j - 1] !== " ") {
        flush();
        out.push({ t: "italic", v: s.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
    }
    if (s[i] === "[") {
      const m = /^\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/.exec(s.slice(i, i + 720));
      const href = m ? safeHref(m[2]!) : null;
      if (m && href) {
        flush();
        out.push({ t: "link", v: m[1]!, href });
        i += m[0].length;
        continue;
      }
    }
    buf += s[i];
    i++;
  }
  flush();
  return out;
}

export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { kind: "ul" | "ol"; items: MdInline[][] } | null = null;
  const endPara = () => {
    if (para.length) blocks.push({ t: "p", c: parseInline(para.join(" ")) });
    para = [];
  };
  const endList = () => {
    if (list) blocks.push({ t: list.kind, items: list.items });
    list = null;
  };
  for (const raw of text.slice(0, MAX_CHARS).split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^(#{1,3})\s+(.+)$/.exec(line);
    const li = /^(?:([-*])|(\d{1,3})[.)])\s+(.+)$/.exec(line);
    if (!line) {
      endPara();
      endList();
    } else if (h) {
      endPara();
      endList();
      blocks.push({ t: "heading", level: h[1]!.length as 1 | 2 | 3, c: parseInline(h[2]!) });
    } else if (li) {
      endPara();
      const kind = li[1] ? "ul" : "ol";
      if (list && list.kind !== kind) endList();
      list ??= { kind, items: [] };
      list.items.push(parseInline(li[3]!));
    } else {
      endList();
      para.push(line);
    }
  }
  endPara();
  endList();
  return blocks;
}
