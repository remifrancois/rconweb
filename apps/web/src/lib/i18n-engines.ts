/** Setup help shown in the server form for each engine (GameHint). `{port}` is the status query port. */
export const engineHintsEn = {
  // quakeworld
  quakeworld: "",
  // idtech4
  idtech4: "",
  // moh
  moh: "",
  // bf1942
  bf1942: "",
  // bf2
  bf2: "",
  // frostbite
  frostbite: "",
  // battleye
  battleye: "",
  // hll
  hll: "The RCON port is chosen by your host: copy it from the host's control panel (often the game port + 2, such as 7779), with the RCON password. Status, players and log all use it. The password can be read by anyone on the network path. Console: type help for the commands, such as kick <player id> \"reason\", ban <player id> <hours> \"reason\" (0 = permanent) or map <map id>. The map changes after the game's 60 second countdown.",
  // rust
  rust: "Start the server with +rcon.web 1, +rcon.port 28016 and +rcon.password (the word password itself turns RCON off). RCON travels in clear text: keep it on a LAN or VPN. Status uses the query port: the higher of the game and RCON ports + 1 (28017), unless server.queryport is set. If it is set to another value, type that one as the port. After 5 wrong passwords, Rust blocks the panel for 5 minutes. For a timed ban, use panelban <steamid> <minutes> \"name\" \"reason\" (0 = permanent).",
  // punkbuster
  punkbuster: "",
  // gbx
  gbx: "",
};

export const engineHintsFr: Record<keyof typeof engineHintsEn, string> = {
  // quakeworld
  quakeworld: "",
  // idtech4
  idtech4: "",
  // moh
  moh: "",
  // bf1942
  bf1942: "",
  // bf2
  bf2: "",
  // frostbite
  frostbite: "",
  // battleye
  battleye: "",
  // hll
  hll: "Le port RCON est choisi par votre hébergeur : copiez-le depuis son panneau (souvent le port de jeu + 2, par exemple 7779), avec le mot de passe RCON. L'état, les joueurs et le journal passent par lui. Le mot de passe est lisible par quiconque se trouve sur le trajet réseau. Console : tapez help pour voir les commandes, comme kick <id joueur> \"raison\", ban <id joueur> <heures> \"raison\" (0 = définitif) ou map <id carte>. La carte change après le compte à rebours de 60 secondes du jeu.",
  // rust
  rust: "Lancez le serveur avec +rcon.web 1, +rcon.port 28016 et +rcon.password (le mot password lui-même désactive le RCON). Le RCON circule en clair : gardez-le sur un LAN ou un VPN. L'état utilise le port de requête : le plus grand des ports de jeu et RCON + 1 (28017), sauf si server.queryport est défini. S'il a une autre valeur, saisissez-la comme port. Après 5 mots de passe faux, Rust bloque le panneau pendant 5 minutes. Pour un bannissement temporaire, utilisez panelban <steamid> <minutes> \"nom\" \"raison\" (0 = définitif).",
  // punkbuster
  punkbuster: "",
  // gbx
  gbx: "",
};
