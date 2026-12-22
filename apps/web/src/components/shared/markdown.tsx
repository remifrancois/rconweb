import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type MdBlock, type MdInline } from "@rcon/shared";

function Inline({ nodes }: { nodes: MdInline[] }): ReactNode {
  return nodes.map((n, i) => {
    if (n.t === "bold") return <strong key={i}>{n.v}</strong>;
    if (n.t === "italic") return <em key={i}>{n.v}</em>;
    if (n.t === "link")
      return (
        <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          {n.v}
        </a>
      );
    return <Fragment key={i}>{n.v}</Fragment>;
  });
}

const HEADINGS = { 1: "text-lg font-semibold", 2: "text-base font-semibold", 3: "text-sm font-semibold uppercase tracking-wide" } as const;

function Block({ b }: { b: MdBlock }) {
  if (b.t === "heading") return <p className={HEADINGS[b.level]}><Inline nodes={b.c} /></p>;
  if (b.t === "p") return <p><Inline nodes={b.c} /></p>;
  const Tag = b.t;
  return (
    <Tag className={b.t === "ul" ? "list-disc pl-5" : "list-decimal pl-5"}>
      {b.items.map((it, i) => (
        <li key={i}>
          <Inline nodes={it} />
        </li>
      ))}
    </Tag>
  );
}

/** Safe Markdown subset (headings, lists, bold, italic, links). Builds elements from a parsed tree, never from HTML. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={`grid gap-2 text-sm ${className ?? ""}`}>
      {parseMarkdown(text).map((b, i) => (
        <Block key={i} b={b} />
      ))}
    </div>
  );
}
