import type { GameProtocol } from "@rcon/shared";
import { parseMaps, parseQ3Status, parseStatus } from "../games/status.js";
import { quakeworldDriver } from "./engines/quakeworld.js";
import { idtech4Driver } from "./engines/idtech4.js";
import { mohDriver } from "./engines/moh.js";
import { bf1942Driver } from "./engines/bf1942.js";
import { bf2Driver } from "./engines/bf2.js";
import { frostbiteDriver } from "./engines/frostbite.js";
import { battleyeDriver } from "./engines/battleye.js";
import { hllDriver } from "./engines/hll.js";
import { rustDriver } from "./engines/rust.js";
import { punkbusterDriver } from "./engines/punkbuster.js";
import { gbxDriver } from "./engines/gbx.js";
import { GoldSrcRconClient } from "./goldsrc-rcon.js";
import { MinecraftRconClient, parseMcList } from "./minecraft.js";
import { Q3RconClient } from "./q3.js";
import { SourceRconClient } from "./source-rcon.js";
import { blankPlayer, type ProtocolDriver } from "./types.js";

/** Source and GoldSrc share their console: same `status`, same `maps *`. */
const valve = {
  batch: true,
  players: async (exec) => parseStatus(await exec("status")).players,
  maps: async (exec) => parseMaps(await exec("maps *")),
} satisfies Partial<ProtocolDriver>;

/** Protocols the panel can administer servers with. Adding one = one file in engines/ and one line here. */
export const DRIVERS: Partial<Record<GameProtocol, ProtocolDriver>> = {
  "source-tcp": { ...valve, client: (t) => new SourceRconClient(t) },
  "goldsrc-udp": { ...valve, client: (t) => new GoldSrcRconClient(t) },
  // One command per request: Quake III does not split RCON lines on ";".
  "q3-udp": { batch: false, client: (t) => new Q3RconClient(t), players: async (exec) => parseQ3Status(await exec("status")).players },
  "minecraft-tcp": { batch: false, client: (t) => new MinecraftRconClient(t), players: async (exec) => parseMcList(await exec("list")).names.map(blankPlayer) },
  "quakeworld-udp": quakeworldDriver,
  "idtech4-udp": idtech4Driver,
  "moh-udp": mohDriver,
  "bf1942-tcp": bf1942Driver,
  "bf2-tcp": bf2Driver,
  "frostbite-tcp": frostbiteDriver,
  "battleye-udp": battleyeDriver,
  "hll-tcp": hllDriver,
  "rust-ws": rustDriver,
  "punkbuster-udp": punkbusterDriver,
  "gbx-tcp": gbxDriver,
};
