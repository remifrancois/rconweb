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
  frostbite: "The port above is the game port. The admin port is a separate TCP port (usually 47200 for Battlefield 3 and 4, 48888 for Bad Company 2): open it for the panel only. The password is admin.password in Admin/Startup.txt (vars.adminPassword in AdminScripts/startup.txt on Bad Company 2). It is sent hashed, but the rest of the connection is not encrypted.",
  // battleye
  battleye: "In BEServer_x64.cfg (BattlEye folder) set RConPassword, RConPort (2306 here, never the game port) and RestrictRCon 0. The password travels in clear text: use a VPN or a trusted network. Status is read from the Steam query port, {port} here: Arma 3 uses game port + 1, for DayZ set steamQueryPort = {port}; in serverDZ.cfg.",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "Uses the game port. On the server: pb_sv_writecfg pbucon.use, restart PunkBuster, then pb_sv_usessionlimit 10 and pb_sv_uconadd 1 <panel IP> <user> <password> (type 3 also sends the game's log). The server answers to the panel's own address: behind NAT or Docker, type the user as user@public-ip:port and forward that UDP port. The encryption is weak: use a password of its own.",
  // gbx
  gbx: "Port: the server's xmlrpc_port (5000). In the server configuration (dedicated_cfg.txt), set xmlrpc_allowremote to the panel's IP address and change the default passwords in authorization_levels: SuperAdmin gives every right. The password travels in clear text, so use a trusted network or a tunnel. Console: a method name, then its values, with text in double quotes, such as ChatSendServerMessage \"Hello\" or SetMaxPlayers 16; true, 0.5 and lists [\"a\", \"b\"] work too. The panel adds maps, map, kick, ban and unban. Bans are permanent only (0 minutes).",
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
  frostbite: "Le port ci-dessus est le port de jeu. Le port d'administration est un port TCP séparé (en général 47200 pour Battlefield 3 et 4, 48888 pour Bad Company 2) : ouvrez-le seulement pour le panneau. Le mot de passe est admin.password dans Admin/Startup.txt (vars.adminPassword dans AdminScripts/startup.txt pour Bad Company 2). Il est envoyé haché, mais le reste de la connexion n'est pas chiffré.",
  // battleye
  battleye: "Dans BEServer_x64.cfg (dossier BattlEye), définissez RConPassword, RConPort (2306 ici, jamais le port du jeu) et RestrictRCon 0. Le mot de passe circule en clair : utilisez un VPN ou un réseau de confiance. L'état est lu sur le port de requête Steam, {port} ici : Arma 3 utilise le port du jeu + 1, pour DayZ mettez steamQueryPort = {port}; dans serverDZ.cfg.",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "Utilise le port du jeu. Sur le serveur : pb_sv_writecfg pbucon.use, redémarrez PunkBuster, puis pb_sv_usessionlimit 10 et pb_sv_uconadd 1 <IP du panel> <utilisateur> <mot de passe> (le type 3 envoie aussi le journal du jeu). Le serveur répond à l'adresse propre du panel : derrière un NAT ou Docker, saisissez l'utilisateur sous la forme utilisateur@ip-publique:port et redirigez ce port UDP. Le chiffrement est faible : utilisez un mot de passe dédié.",
  // gbx
  gbx: "Port : le xmlrpc_port du serveur (5000). Dans la configuration du serveur (dedicated_cfg.txt), mettez l'adresse IP du panneau dans xmlrpc_allowremote et changez les mots de passe par défaut dans authorization_levels : SuperAdmin donne tous les droits. Le mot de passe circule en clair : utilisez un réseau de confiance ou un tunnel. Console : un nom de méthode, puis ses valeurs, avec le texte entre guillemets doubles, comme ChatSendServerMessage \"Bonjour\" ou SetMaxPlayers 16 ; true, 0.5 et les listes [\"a\", \"b\"] marchent aussi. Le panneau ajoute maps, map, kick, ban et unban. Les bans sont seulement permanents (0 minute).",
};
