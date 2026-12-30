import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, FONTS, PRESET_THEMES, THEME_COLORS, contrastRatio, isHexColor, lowContrast, mixColors, readableOn, themeVariables } from "@rcon/shared";

describe("themes", () => {
  it("computes contrast like WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(readableOn("#ffe14d")).toBe("#0a0a0a");
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
  });

  it("has readable, complete presets in light and dark", () => {
    expect(new Set(PRESET_THEMES.map((t) => t.id)).size).toBe(PRESET_THEMES.length);
    for (const t of PRESET_THEMES) {
      expect(FONTS[t.font], t.id).toBeDefined();
      for (const mode of ["light", "dark"] as const) {
        const p = t[mode];
        for (const c of THEME_COLORS) expect(isHexColor(p[c]), `${t.id} ${mode} ${c}`).toBe(true);
        expect(lowContrast(p), `${t.id} ${mode}`).toEqual([]);
        const v = themeVariables(p);
        const text = [["--primary-foreground", "--primary"], ["--accent-foreground", "--accent"], ["--sidebar-foreground", "--sidebar"], ["--sidebar-accent-foreground", "--sidebar-accent"], ["--muted-foreground", "--muted"], ["--muted-foreground", "--sidebar"], ["--foreground", "--muted"]] as const;
        for (const [a, b] of text) expect(contrastRatio(v[a]!, v[b]!), `${t.id} ${mode} ${a} on ${b}`).toBeGreaterThanOrEqual(4.5);
        // Light themes are light, dark ones dark.
        expect(contrastRatio(p.background, mode === "light" ? "#000000" : "#ffffff"), `${t.id} ${mode}`).toBeGreaterThan(12);
      }
    }
  });

  it("flags unreadable colours and only accepts plain hex", () => {
    const p = { ...PRESET_THEMES[0]!.dark, foreground: "#222222" };
    expect(lowContrast(p)).toEqual(CONTRAST_PAIRS.filter(([a]) => a === "foreground"));
    for (const bad of ["red", "#fff", "#12345g", "#123456;}body{}", "url(x)", 7, null]) expect(isHexColor(bad), String(bad)).toBe(false);
  });
});
