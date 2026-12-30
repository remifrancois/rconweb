import { useSyncExternalStore } from "react";
import { DEFAULT_THEME_ID, FONTS, PRESET_THEMES, THEME_COLORS, isHexColor, themeVariables, type Appearance, type FontId, type Theme, type ThemePalette } from "@rcon/shared";

/**
 * The skin in use: the panel's shared theme, or the one this browser prefers. It is written as CSS
 * variables in one <style> element, so light and dark mode keep working as before.
 */
export interface SkinChoice {
  /** "panel" follows the shared default; "custom" is the theme edited in this browser; else a theme id. */
  theme: string;
  /** null = the font of the theme. */
  font: FontId | null;
  custom: Theme | null;
}

const KEY = "rcon.skin";
const CACHE = "rcon.skin.panel";
const INITIAL: SkinChoice = { theme: "panel", font: null, custom: null };
const EMPTY: Appearance = { defaultId: DEFAULT_THEME_ID, themes: [] };

const isFont = (v: unknown): v is FontId => typeof v === "string" && Object.hasOwn(FONTS, v);
const isPalette = (v: unknown): v is ThemePalette => !!v && typeof v === "object" && THEME_COLORS.every((c) => isHexColor((v as Record<string, unknown>)[c]));
/** Stored or received themes are checked before they get near a style sheet. */
export const isTheme = (v: unknown): v is Theme => {
  const t = v as Theme | null;
  return !!t && typeof t === "object" && typeof t.id === "string" && typeof t.name === "string" && isFont(t.font) && isPalette(t.light) && isPalette(t.dark);
};

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode: keep it for this tab only
  }
}

export function parseChoice(v: unknown): SkinChoice {
  const c = (v && typeof v === "object" ? v : {}) as Partial<SkinChoice>;
  const custom = isTheme(c.custom) ? c.custom : null;
  const theme = typeof c.theme === "string" && (c.theme !== "custom" || custom) ? c.theme : "panel";
  return { theme, font: isFont(c.font) ? c.font : null, custom };
}
function parsePanel(v: unknown): Appearance {
  const a = (v && typeof v === "object" ? v : {}) as Partial<Appearance>;
  return { defaultId: typeof a.defaultId === "string" ? a.defaultId : DEFAULT_THEME_ID, themes: Array.isArray(a.themes) ? a.themes.filter(isTheme) : [] };
}

/** The theme to show. One that was deleted falls back to the panel's, then to the original look. */
export function resolveSkin(choice: SkinChoice, panel: Appearance): Theme {
  const find = (id: string) => PRESET_THEMES.find((t) => t.id === id) ?? panel.themes.find((t) => t.id === id);
  const picked = choice.theme === "custom" ? choice.custom : choice.theme === "panel" ? undefined : find(choice.theme);
  return picked ?? find(panel.defaultId) ?? PRESET_THEMES[0]!;
}

/** Style sheet of a theme. The original look is the one already in index.css: only its font may change. */
export function skinCss(theme: Theme, font: FontId | null): string {
  const block = (selector: string, vars: Record<string, string>) => `${selector}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;
  const fontCss = block("html:root", { "--app-font": FONTS[font ?? theme.font].stack });
  if (theme.id === DEFAULT_THEME_ID) return fontCss;
  return [fontCss, block("html:root:not(.dark)", themeVariables(theme.light)), block("html:root.dark", themeVariables(theme.dark))].join("\n");
}

let choice = INITIAL;
let panel = EMPTY;
/** Shown while the editor is open, before anything is saved. */
let preview: { theme: Theme; font: FontId | null } | null = null;
let snapshot = { choice, panel };
const listeners = new Set<() => void>();

function apply(): void {
  let el = document.getElementById("skin") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "skin";
    document.head.append(el);
  }
  el.textContent = preview ? skinCss(preview.theme, preview.font) : skinCss(resolveSkin(choice, panel), choice.font);
}
function update(): void {
  snapshot = { choice, panel };
  apply();
  listeners.forEach((l) => l());
}

/** Call once before the first render: the last known colours are there from the first frame. */
export function initSkin(): void {
  choice = parseChoice(readJson(KEY));
  panel = parsePanel(readJson(CACHE));
  update();
  // Another tab of the same browser changed the skin.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    choice = parseChoice(readJson(KEY));
    update();
  });
}

export function setSkin(next: Partial<SkinChoice>): void {
  choice = parseChoice({ ...choice, ...next });
  preview = null;
  writeJson(KEY, choice);
  update();
}

export function setPanelAppearance(a: Appearance): void {
  panel = parsePanel(a);
  writeJson(CACHE, panel);
  update();
}

export function previewSkin(theme: Theme | null, font: FontId | null = null): void {
  preview = theme && isTheme(theme) ? { theme, font } : null;
  apply();
}

export function useSkin() {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
  return { ...s, theme: resolveSkin(s.choice, s.panel) };
}
