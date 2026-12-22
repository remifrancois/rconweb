import type { GameId } from "@rcon/shared";
import catalogJson from "./map-catalog.json";

/** Map pictures exist for the Counter-Strike games only; every other game uses the neutral tile. */
const catalog = catalogJson as Partial<Record<GameId, string[]>>;
const sets = Object.fromEntries(Object.entries(catalog).map(([g, l]) => [g, new Set(l)])) as Partial<Record<GameId, Set<string>>>;

/** "workshop/123/de_foo", "DE_DUST2.bsp" -> "de_dust2" */
export function cleanMapName(raw: string): string {
  return raw.split("/").pop()!.replace(/\.bsp$/i, "").toLowerCase();
}

/** When a game has no picture of a map, borrow the closest game's (e.g. de_mirage on a CS:S server). */
const FALLBACK: Partial<Record<GameId, GameId[]>> = { cs16: ["css", "cs2"], css: ["cs2", "cs16"], cs2: ["css", "cs16"] };

/** Preview image URL for a map, or null when we have none. Images live in public/maps/<game>/. */
export function mapImage(game: GameId, map: string | undefined | null): string | null {
  if (!map) return null;
  const n = cleanMapName(map);
  const from = [game, ...(FALLBACK[game] ?? [])].find((g) => sets[g]?.has(n));
  return from ? `${import.meta.env.BASE_URL}maps/${from}/${n}.jpg` : null;
}

/** Every map we have a preview for, per game. */
export const mapCatalog = (game: GameId): string[] => catalog[game] ?? [];

/** "de_dust2" -> "Dust2", "cs_italy" -> "Italy" */
export function prettyMap(map: string): string {
  const parts = cleanMapName(map).split("_");
  const name = parts.length > 1 ? parts.slice(1).join(" ") : parts[0]!;
  return name.charAt(0).toUpperCase() + name.slice(1);
}
