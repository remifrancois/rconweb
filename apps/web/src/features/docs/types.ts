import type { Lang } from "@/lib/i18n";

/** Documentation text lives next to its page (one lazy chunk) instead of the main catalogue. Both languages are required. */
export type Text = Record<Lang, string>;
export const text = (en: string, fr: string): Text => ({ en, fr });

export type DocGame = "css" | "cs2";
export const DOC_GAMES: DocGame[] = ["css", "cs2"];
export const isDocGame = (v: string | undefined): v is DocGame => v === "css" || v === "cs2";
