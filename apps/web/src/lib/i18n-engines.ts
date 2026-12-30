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
  battleye: "In BEServer_x64.cfg (BattlEye folder) set RConPassword, RConPort (2306 here, never the game port) and RestrictRCon 0. The password travels in clear text: use a VPN or a trusted network. Status is read from the Steam query port, {port} here: Arma 3 uses game port + 1, for DayZ set steamQueryPort = {port}; in serverDZ.cfg.",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "Uses the game port. On the server: pb_sv_writecfg pbucon.use, restart PunkBuster, then pb_sv_usessionlimit 10 and pb_sv_uconadd 1 <panel IP> <user> <password> (type 3 also sends the game's log). The server answers to the panel's own address: behind NAT or Docker, type the user as user@public-ip:port and forward that UDP port. The encryption is weak: use a password of its own.",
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
  battleye: "Dans BEServer_x64.cfg (dossier BattlEye), définissez RConPassword, RConPort (2306 ici, jamais le port du jeu) et RestrictRCon 0. Le mot de passe circule en clair : utilisez un VPN ou un réseau de confiance. L'état est lu sur le port de requête Steam, {port} ici : Arma 3 utilise le port du jeu + 1, pour DayZ mettez steamQueryPort = {port}; dans serverDZ.cfg.",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "Utilise le port du jeu. Sur le serveur : pb_sv_writecfg pbucon.use, redémarrez PunkBuster, puis pb_sv_usessionlimit 10 et pb_sv_uconadd 1 <IP du panel> <utilisateur> <mot de passe> (le type 3 envoie aussi le journal du jeu). Le serveur répond à l'adresse propre du panel : derrière un NAT ou Docker, saisissez l'utilisateur sous la forme utilisateur@ip-publique:port et redirigez ce port UDP. Le chiffrement est faible : utilisez un mot de passe dédié.",
  // gbx
  gbx: "",
};
