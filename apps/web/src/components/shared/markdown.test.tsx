import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "./markdown";

describe("Markdown", () => {
  it("renders the subset and gives links rel=noopener noreferrer", () => {
    const html = renderToStaticMarkup(<Markdown text={"# Title\n\nSee [docs](https://example.com/a?b=1&c=2) and **bold**.\n\n- one\n- two"} />);
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"');
    expect(html).toContain("<li>one</li>");
  });
  it("never emits raw HTML or script links", () => {
    const html = renderToStaticMarkup(<Markdown text={'<img src=x onerror=alert(1)> <script>alert(1)</script> [x](javascript:alert(1))'} />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;script&gt;");
  });
});
