/** Setup help shown in the server form for each engine (GameHint). `{port}` is the status query port. */
export const engineHintsEn = {
  // quakeworld
  quakeworld: "Set rcon_password in the server config; RCON uses the game port. MVDSV and FTE need sv_crypt_rcon 1 (the default in MVDSV) and a clock within a minute of the panel's. Older servers get the password in clear text. For bans to survive a restart, add \"exec listip.cfg\" to the config.",
  // idtech4
  idtech4: "Set net_serverRemoteConsolePassword in the server config; RCON uses the game port. The password is sent in clear text and may not contain %. These games have no ban command.",
  // moh
  moh: "Set rconpassword in the server config; RCON uses the game port and sends the password in clear text. Open UDP port 12300 (net_gamespy_port) to see scores without RCON. Bans need OpenMoHAA and are always permanent.",
  // bf1942
  bf1942: "",
  // bf2
  bf2: "",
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
  quakeworld: "Définissez rcon_password dans la config du serveur ; RCON utilise le port de jeu. MVDSV et FTE exigent sv_crypt_rcon 1 (par défaut sur MVDSV) et une horloge à moins d'une minute de celle du panel. Les anciens serveurs reçoivent le mot de passe en clair. Pour garder les bannissements après un redémarrage, ajoutez \"exec listip.cfg\" à la config.",
  // idtech4
  idtech4: "Définissez net_serverRemoteConsolePassword dans la config du serveur ; RCON utilise le port de jeu. Le mot de passe est envoyé en clair et ne peut pas contenir %. Ces jeux n'ont pas de commande de bannissement.",
  // moh
  moh: "Définissez rconpassword dans la config du serveur ; RCON utilise le port de jeu et envoie le mot de passe en clair. Ouvrez le port UDP 12300 (net_gamespy_port) pour voir les scores sans RCON. Les bannissements demandent OpenMoHAA et sont toujours permanents.",
  // bf1942
  bf1942: "",
  // bf2
  bf2: "",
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
