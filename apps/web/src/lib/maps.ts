import { GAMES, type GameId, type GameFamily } from "@rcon/shared";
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

/** Games whose map names are plain words: "battle_of_britain" has no "battle" map type, unlike "de_dust2" or "MP_Siege". */
const WHOLE_NAMES = new Set<GameFamily>(["refractor", "hll", "battleye"]);

/** Map type (de, ctf, MP...) and name, as written by the game. */
export function mapParts(map: string, game?: GameId): { type: string | null; name: string } {
  const at = map.indexOf("_");
  if (at <= 0 || at === map.length - 1 || (game && WHOLE_NAMES.has(GAMES[game].family))) return { type: null, name: map };
  return { type: map.slice(0, at), name: map.slice(at + 1) };
}

/** A readable name: de_dust2 -> Dust2, foy_warfare -> Foy warfare (Hell Let Loose). */
export function prettyMap(map: string, game?: GameId): string {
  const name = mapParts(cleanMapName(map), game).name.replace(/_/g, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}
