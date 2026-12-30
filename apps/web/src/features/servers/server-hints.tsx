import { GAMES, queryPort, type GameId } from "@rcon/shared";
import { useT } from "@/lib/i18n";

const HINT_KEYS = {
  "ql-rcon": "qlRcon",
  "ut-query": "utQuery",
  "ut-webadmin": "utWebadmin",
  "minecraft-rcon": "minecraftRcon",
  "q3-rcon": "q3Rcon",
  quakeworld: "quakeworld",
  idtech4: "idtech4",
  moh: "moh",
  bf1942: "bf1942",
  bf2: "bf2",
  frostbite: "frostbite",
  battleye: "battleye",
  hll: "hll",
  rust: "rust",
  punkbuster: "punkbuster",
  gbx: "gbx",
} as const;

/** Game-specific setup help (RCON settings, query ports), or nothing when the game needs none. */
export function ServerHints({ game, port }: { game: GameId; port: number }) {
  const { t } = useT();
  const { hints } = GAMES[game];
  if (hints.length === 0) return null;
  return (
    <ul className="grid gap-1 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
      {hints.map((h) => (
        <li key={h}>{t(`servers.hint.${HINT_KEYS[h]}`, { port: queryPort(game, port) })}</li>
      ))}
    </ul>
  );
}
