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
  gbx: "",
};
