import { DEFAULT_THEME_ID, FONT_IDS, PRESET_THEMES, THEME_COLORS, isHexColor, type Appearance, type Theme, type ThemeInput, type ThemePalette } from "@rcon/shared";
import type { DB } from "../lib/db.js";

export const MAX_THEMES = 50;

const isPalette = (v: unknown): v is ThemePalette => !!v && typeof v === "object" && THEME_COLORS.every((c) => isHexColor((v as Record<string, unknown>)[c]));

/** Themes saved for everyone, and which one the panel uses by default. */
export class AppearanceRepo {
  constructor(private readonly db: DB) {}

  themes(): Theme[] {
    const rows = this.db.prepare("SELECT id, data FROM themes ORDER BY rowid").all() as { id: string; data: string }[];
    return rows.flatMap(({ id, data }) => {
      try {
        const t = JSON.parse(data) as ThemeInput;
        return isPalette(t.light) && isPalette(t.dark) && FONT_IDS.includes(t.font) ? [{ id, name: String(t.name), font: t.font, light: t.light, dark: t.dark }] : [];
      } catch {
        return [];
      }
    });
  }

  exists(id: string): boolean {
    return PRESET_THEMES.some((t) => t.id === id) || this.themes().some((t) => t.id === id);
  }

  defaultId(): string {
    const row = this.db.prepare("SELECT value FROM panel_settings WHERE key = 'theme'").get() as { value: string } | undefined;
    return row && this.exists(row.value) ? row.value : DEFAULT_THEME_ID;
  }

  setDefault(id: string): void {
    this.db.prepare("INSERT INTO panel_settings (key, value) VALUES ('theme', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(id);
  }

  /** The sign-in page only learns the theme it has to show. */
  view(signedIn: boolean): Appearance {
    const defaultId = this.defaultId();
    const themes = this.themes();
    return { defaultId, themes: signedIn ? themes : themes.filter((t) => t.id === defaultId) };
  }

  save(id: string, input: ThemeInput): Theme {
    this.db.prepare("INSERT INTO themes (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data").run(id, JSON.stringify(input));
    return { id, ...input };
  }

  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM themes WHERE id = ?").run(id).changes > 0;
  }
}
