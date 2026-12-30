import type { GameId } from "../types.js";
import { GAME_FAMILIES, type GameCapabilities, type GameFamily, type GameModule } from "./module.js";
import { cs16 } from "./cs16.js";
import { css } from "./css.js";
import { cs2 } from "./cs2.js";
import { tf2 } from "./tf2.js";
import { l4d2 } from "./l4d2.js";
import { gmod } from "./gmod.js";
import { q3a } from "./q3a.js";
import { ql } from "./ql.js";
import { minecraft } from "./minecraft.js";
import { ut99 } from "./ut99.js";
import { ut2004 } from "./ut2004.js";
import { qw } from "./qw.js";
import { doom3 } from "./doom3.js";
import { quake4 } from "./quake4.js";
import { mohaa } from "./mohaa.js";
import { bf1942 } from "./bf1942.js";
import { bf2 } from "./bf2.js";
import { bfbc2 } from "./bfbc2.js";
import { bf3 } from "./bf3.js";
import { bf4 } from "./bf4.js";
import { arma3 } from "./arma3.js";
import { dayz } from "./dayz.js";
import { hll } from "./hll.js";
import { rust } from "./rust.js";
import { punkbuster } from "./punkbuster.js";
import { tmf } from "./tmf.js";
import { tm2020 } from "./tm2020.js";
import { wc3 } from "./wc3.js";
import { fortnite } from "./fortnite.js";

export * from "./module.js";

/** The game module registry. Adding a game = one file in this folder, one line here, one id in GameId. */
export const GAME_MODULES: Record<GameId, GameModule> = {
  cs16, css, cs2, tf2, l4d2, gmod, q3a, ql, minecraft, ut99, ut2004,
  qw, doom3, quake4, mohaa, bf1942, bf2, bfbc2, bf3, bf4, arma3, dayz, hll, rust, punkbuster, tmf, tm2020,
  wc3, fortnite,
};

export const GAME_IDS = Object.keys(GAME_MODULES) as GameId[];

/** Games the panel can poll and administer as servers. */
export const SERVER_GAME_IDS = GAME_IDS.filter((g) => GAME_MODULES[g].caps.server);

/** Games that can be played in a tournament (every module). */
export const TOURNAMENT_GAME_IDS = GAME_IDS;

/** Games the SteamCMD server manager (agent) can install and run. */
export const AGENT_GAME_IDS = GAME_IDS.filter((g) => GAME_MODULES[g].caps.serverManager);

export const hasCap = (game: GameId, cap: keyof GameCapabilities): boolean => GAME_MODULES[game].caps[cap];

/** Server games grouped by family, in display order (for the game picker). */
export function gamesByFamily(ids: readonly GameId[] = SERVER_GAME_IDS): { family: GameFamily; label: string; games: GameModule[] }[] {
  const out = new Map<GameFamily, GameModule[]>();
  for (const id of ids) {
    const m = GAME_MODULES[id];
    out.set(m.family, [...(out.get(m.family) ?? []), m]);
  }
  return [...out.entries()]
    .sort(([a], [b]) => GAME_FAMILIES[a].order - GAME_FAMILIES[b].order)
    .map(([family, games]) => ({ family, label: GAME_FAMILIES[family].label, games }));
}

/** Port of the status query: the game port plus the module's offset (Unreal Tournament). */
export const queryPort = (game: GameId, port: number): number => port + GAME_MODULES[game].queryPortOffset;

/** The Counter-Strike games: the only ones with log, match, rank and preset automation. */
export const isCounterStrike = (game: GameId): boolean => game === "cs16" || game === "css" || game === "cs2";

/** Join link for a server, or null when the game has none (only Steam games get steam://connect). */
export function joinUrl(game: GameId, host: string, port: number): string | null {
  return GAME_MODULES[game].join === "steam" ? `steam://connect/${host}:${port}` : null;
}
