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
  frostbite: "The port above is the game port. The admin port is a separate TCP port (usually 47200 for Battlefield 3 and 4, 48888 for Bad Company 2): open it for the panel only. The password is admin.password in Admin/Startup.txt (vars.adminPassword in AdminScripts/startup.txt on Bad Company 2). It is sent hashed, but the rest of the connection is not encrypted.",
  // battleye
  battleye: "",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "",
  // gbx
  gbx: "Port: the server's xmlrpc_port (5000). In the server configuration (dedicated_cfg.txt), set xmlrpc_allowremote to the panel's IP address and change the default passwords in authorization_levels: SuperAdmin gives every right. The password travels in clear text, so use a trusted network or a tunnel. Console: a method name, then its values, with text in double quotes, such as ChatSendServerMessage \"Hello\" or SetMaxPlayers 16; true, 0.5 and lists [\"a\", \"b\"] work too. The panel adds maps, map, kick, ban and unban. Bans are permanent only (0 minutes).",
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
  frostbite: "Le port ci-dessus est le port de jeu. Le port d'administration est un port TCP séparé (en général 47200 pour Battlefield 3 et 4, 48888 pour Bad Company 2) : ouvrez-le seulement pour le panneau. Le mot de passe est admin.password dans Admin/Startup.txt (vars.adminPassword dans AdminScripts/startup.txt pour Bad Company 2). Il est envoyé haché, mais le reste de la connexion n'est pas chiffré.",
  // battleye
  battleye: "",
  // hll
  hll: "",
  // rust
  rust: "",
  // punkbuster
  punkbuster: "",
  // gbx
  gbx: "Port : le xmlrpc_port du serveur (5000). Dans la configuration du serveur (dedicated_cfg.txt), mettez l'adresse IP du panneau dans xmlrpc_allowremote et changez les mots de passe par défaut dans authorization_levels : SuperAdmin donne tous les droits. Le mot de passe circule en clair : utilisez un réseau de confiance ou un tunnel. Console : un nom de méthode, puis ses valeurs, avec le texte entre guillemets doubles, comme ChatSendServerMessage \"Bonjour\" ou SetMaxPlayers 16 ; true, 0.5 et les listes [\"a\", \"b\"] marchent aussi. Le panneau ajoute maps, map, kick, ban et unban. Les bans sont seulement permanents (0 minute).",
};
