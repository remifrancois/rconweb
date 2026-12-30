/** Setup help shown in the server form for each engine (GameHint). `{port}` is the status query port. */
export const engineHintsEn = {
  // quakeworld
  quakeworld: "",
  // idtech4
  idtech4: "",
  // moh
  moh: "",
  // bf1942
  bf1942: "Battlefield 1942: put admin.enableRemoteConsole <user> <password> 4711 in the server's settings, then use the same user name and password here (31 characters each at most). They travel almost in clear text, keep the port on a LAN or VPN. Status uses UDP {port} (game.gameSpyPort), or the port 1000 below for a LAN server.",
  // bf2
  bf2: "Battlefield 2: set port and password in admin/default.cfg (or ModManager's settings). Commands travel in clear text, keep the port on a LAN or VPN. Status uses UDP {port} (sv.gameSpyPort). Live chat needs ModManager. Only maps in the server's map list can be loaded.",
  // frostbite
  frostbite: "",
  // battleye
  battleye: "",
  // hll
  hll: "",
  // rust
  rust: "",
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
  bf1942: "Battlefield 1942 : mettez admin.enableRemoteConsole <utilisateur> <mot de passe> 4711 dans la configuration du serveur, puis les mêmes identifiants ici (31 caractères maximum chacun). Ils transitent presque en clair, gardez le port sur un LAN ou un VPN. L'état passe par UDP {port} (game.gameSpyPort), ou 1000 plus bas pour un serveur LAN.",
  // bf2
  bf2: "Battlefield 2 : définissez port et password dans admin/default.cfg (ou la configuration de ModManager). Les commandes transitent en clair, gardez le port sur un LAN ou un VPN. L'état passe par UDP {port} (sv.gameSpyPort). Le chat en direct demande ModManager. Seules les cartes de la liste du serveur peuvent être chargées.",
  // frostbite
  frostbite: "",
  // battleye
  battleye: "",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "",
  // gbx
  gbx: "",
};
