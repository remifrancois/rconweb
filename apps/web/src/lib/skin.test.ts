import { describe, expect, it } from "vitest";
import { PRESET_THEMES, type Theme } from "@rcon/shared";
import { parseChoice, resolveSkin, skinCss } from "./skin";

const navy = PRESET_THEMES.find((t) => t.id === "navy")!;
const club: Theme = { ...navy, id: "theme-1", name: "Club" };

describe("skin", () => {
  it("follows the panel until something else is picked", () => {
    const panel = { defaultId: "theme-1", themes: [club] };
    expect(resolveSkin(parseChoice(null), panel)).toBe(club);
    expect(resolveSkin(parseChoice({ theme: "military" }), panel).id).toBe("military");
    // The picked theme was deleted, then the panel's too.
    expect(resolveSkin(parseChoice({ theme: "theme-gone" }), panel)).toBe(club);
    expect(resolveSkin(parseChoice({ theme: "theme-gone" }), { defaultId: "theme-gone", themes: [] }).id).toBe("graphite");
  });

  it("ignores damaged or hostile stored values", () => {
    const evil = { ...navy, dark: { ...navy.dark, background: "#000}body{display:none}" } };
    expect(parseChoice({ theme: "custom", custom: evil, font: "constructor" })).toEqual({ theme: "panel", font: null, custom: null });
    for (const v of [7, "x", [], { theme: 3 }]) expect(parseChoice(v)).toEqual({ theme: "panel", font: null, custom: null });
  });

  it("writes both modes, and only the font for the original look", () => {
    const css = skinCss(navy, "jetbrains");
    expect(css).toContain("--app-font:'JetBrains Mono Variable', monospace");
    expect(css).toMatch(/:not\(\.dark\)\{--background:#f5f8fd/);
    expect(css).toMatch(/\.dark\{--background:#081226/);
    expect(skinCss(PRESET_THEMES[0]!, null)).toBe("html:root{--app-font:'Geist Variable', sans-serif}");
  });
});
