/**
 * Skins: a theme is eight colours for light mode and eight for dark mode, everything else is derived.
 * Colours are always #rrggbb, checked on the server and again before they reach a style sheet.
 */
export const THEME_COLORS = ["background", "card", "foreground", "muted", "primary", "accent", "border", "sidebar"] as const;
export type ThemeColor = (typeof THEME_COLORS)[number];
export type ThemePalette = Record<ThemeColor, string>;

export const FONTS = {
  geist: { label: "Geist", stack: "'Geist Variable', sans-serif" },
  inter: { label: "Inter", stack: "'Inter Variable', sans-serif" },
  grotesk: { label: "Space Grotesk", stack: "'Space Grotesk Variable', sans-serif" },
  oxanium: { label: "Oxanium", stack: "'Oxanium Variable', sans-serif" },
  orbitron: { label: "Orbitron", stack: "'Orbitron Variable', sans-serif" },
  jetbrains: { label: "JetBrains Mono", stack: "'JetBrains Mono Variable', monospace" },
  hyperlegible: { label: "Atkinson Hyperlegible", stack: "'Atkinson Hyperlegible Next Variable', sans-serif" },
  system: { label: "System", stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  serif: { label: "Serif", stack: "ui-serif, Georgia, 'Times New Roman', serif" },
} as const;
export type FontId = keyof typeof FONTS;
export const FONT_IDS = Object.keys(FONTS) as [FontId, ...FontId[]];

export interface ThemeInput {
  name: string;
  font: FontId;
  light: ThemePalette;
  dark: ThemePalette;
}
export interface Theme extends ThemeInput {
  id: string;
}

/** What GET /api/appearance answers: the panel's theme, and the themes saved for everyone. */
export interface Appearance {
  defaultId: string;
  themes: Theme[];
}

const palette = (background: string, card: string, foreground: string, muted: string, primary: string, accent: string, border: string, sidebar: string): ThemePalette => ({
  background, card, foreground, muted, primary, accent, border, sidebar,
});

/** The panel's original black and white look. */
export const DEFAULT_THEME_ID = "graphite";

export const PRESET_THEMES: Theme[] = [
  {
    id: DEFAULT_THEME_ID, name: "Graphite", font: "geist",
    light: palette("#ffffff", "#ffffff", "#0a0a0a", "#6b6b6b", "#171717", "#f5f5f5", "#e5e5e5", "#fafafa"),
    dark: palette("#0a0a0a", "#171717", "#fafafa", "#a1a1a1", "#e5e5e5", "#262626", "#2e2e2e", "#171717"),
  },
  {
    id: "navy", name: "Navy blue", font: "geist",
    light: palette("#f5f8fd", "#ffffff", "#0b1b36", "#4d5f7d", "#1d4487", "#dfe9f8", "#cfdaec", "#e9f0fa"),
    dark: palette("#081226", "#0e1c38", "#e8effb", "#9fb1cf", "#7fb0ff", "#1a2f58", "#21365f", "#0b1730"),
  },
  {
    id: "military", name: "Military green", font: "oxanium",
    light: palette("#f5f6ee", "#fdfdf8", "#1e2414", "#59624a", "#46592a", "#e3e8d2", "#d2d8bf", "#eaeddd"),
    dark: palette("#11150c", "#1a2013", "#eaeedd", "#a9b295", "#a9c46c", "#2c3720", "#354027", "#151a0f"),
  },
  {
    id: "desert", name: "Desert sand", font: "geist",
    light: palette("#fbf6ec", "#fffdf8", "#33240f", "#74603f", "#8a4f12", "#f2e4c9", "#e5d5b6", "#f5ecda"),
    dark: palette("#18120a", "#231a0f", "#f6ecda", "#c0ab88", "#e7b15c", "#3a2b18", "#45351f", "#1d160c"),
  },
  {
    id: "crimson", name: "Crimson", font: "grotesk",
    light: palette("#fdf6f6", "#ffffff", "#2c0b0f", "#7a5257", "#a3162a", "#f8e0e2", "#ecd0d3", "#f9ebec"),
    dark: palette("#150709", "#210d10", "#fbeaec", "#c9a2a7", "#ff8a95", "#3d161c", "#481d24", "#1a090c"),
  },
  {
    id: "violet", name: "Violet", font: "grotesk",
    light: palette("#f9f7fd", "#ffffff", "#1f1437", "#625580", "#5b32a8", "#eae2f9", "#dbd0ef", "#f1ecfa"),
    dark: palette("#100a1d", "#1a1230", "#f0eafc", "#b4a5d3", "#bb9bff", "#2e2150", "#382a5e", "#140d25"),
  },
  {
    id: "ocean", name: "Ocean teal", font: "inter",
    light: palette("#f2fafa", "#ffffff", "#08282b", "#456468", "#0b6269", "#d8eff0", "#c4e0e2", "#e5f4f5"),
    dark: palette("#05171a", "#0b2327", "#e2f5f6", "#93b8bc", "#54d0d6", "#133a40", "#1b454c", "#071d20"),
  },
  {
    id: "terminal", name: "Terminal", font: "jetbrains",
    light: palette("#f4f8f2", "#fbfdfa", "#0f2a12", "#4a6650", "#1b6b2a", "#dcecdb", "#c8dcc8", "#e9f2e7"),
    dark: palette("#040a05", "#0a140b", "#b9f5c0", "#7fbb87", "#4ee264", "#12301a", "#1b3f24", "#060e07"),
  },
  {
    id: "contrast", name: "High contrast", font: "hyperlegible",
    light: palette("#ffffff", "#ffffff", "#000000", "#333333", "#0000c8", "#fff2a8", "#000000", "#ffffff"),
    dark: palette("#000000", "#000000", "#ffffff", "#dddddd", "#ffe14d", "#1f3a8a", "#ffffff", "#000000"),
  },
];

export const isHexColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** `t` = 0 gives a, 1 gives b. */
export function mixColors(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. Normal text needs 4.5. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better. */
export const readableOn = (background: string): string => (contrastRatio(background, "#ffffff") >= contrastRatio(background, "#0a0a0a") ? "#ffffff" : "#0a0a0a");

/** The theme's own text colour when it is readable there, else black or white. */
const textOn = (background: string, text: string) => (contrastRatio(background, text) >= 4.5 ? text : readableOn(background));

/** Text and background pairs worth checking in the editor. */
export const CONTRAST_PAIRS: [ThemeColor, ThemeColor][] = [
  ["foreground", "background"], ["foreground", "card"], ["muted", "background"], ["muted", "card"], ["primary", "background"],
];
export const lowContrast = (p: ThemePalette): [ThemeColor, ThemeColor][] => CONTRAST_PAIRS.filter(([a, b]) => contrastRatio(p[a], p[b]) < 4.5);

/** Every CSS variable of the interface (see apps/web/src/index.css) from the eight colours. */
export function themeVariables(p: ThemePalette): Record<string, string> {
  const subtle = mixColors(p.card, p.foreground, 0.05);
  const input = mixColors(p.border, p.foreground, 0.12);
  return {
    "--background": p.background, "--foreground": p.foreground,
    "--card": p.card, "--card-foreground": p.foreground,
    "--popover": p.card, "--popover-foreground": p.foreground,
    "--primary": p.primary, "--primary-foreground": readableOn(p.primary),
    "--secondary": p.accent, "--secondary-foreground": textOn(p.accent, p.foreground),
    "--muted": subtle, "--muted-foreground": p.muted,
    "--accent": p.accent, "--accent-foreground": textOn(p.accent, p.foreground),
    "--border": p.border, "--input": input, "--ring": p.primary,
    "--chart-1": p.primary, "--chart-2": mixColors(p.primary, p.foreground, 0.35), "--chart-3": p.muted,
    "--chart-4": mixColors(p.muted, p.background, 0.35), "--chart-5": mixColors(p.primary, p.background, 0.5),
    "--sidebar": p.sidebar, "--sidebar-foreground": textOn(p.sidebar, p.foreground),
    "--sidebar-primary": p.primary, "--sidebar-primary-foreground": readableOn(p.primary),
    "--sidebar-accent": p.accent, "--sidebar-accent-foreground": textOn(p.accent, p.foreground),
    "--sidebar-border": p.border, "--sidebar-ring": p.primary,
  };
}
