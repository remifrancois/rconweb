/** "Start your own server" guide: CS: Source and CS2, on Linux (Ubuntu / Debian) and Windows. */
import { text, type DocGame, type Text } from "./types";

export type DocOs = "linux" | "windows";
export const DOC_OSES: DocOs[] = ["linux", "windows"];

export interface GuideStep {
  title: Text;
  body: Text[];
  /** One block of commands or a file to copy. `file` is its path, shown above it. */
  code?: { file?: string; value: string };
  link?: { href: string; label: string };
}

interface GameFacts {
  name: string;
  appId: number;
  /** App id asked by the login token page (the game, not the server). */
  tokenAppId: number;
  disk: Text;
  dir: string;
  cfgDir: string;
  start: Record<DocOs, string>;
}

const FACTS: Record<DocGame, GameFacts> = {
  css: {
    name: "CS: Source",
    appId: 232330,
    tokenAppId: 240,
    disk: text("10 GB of free disk space is plenty.", "10 Go d'espace disque libre suffisent largement."),
    dir: "css-server",
    cfgDir: "cstrike/cfg",
    start: {
      linux: "cd ~/css-server\n./srcds_run -game cstrike -console -usercon -port 27015 +maxplayers 16 +map de_dust2",
      windows: "cd C:\\css-server\nsrcds.exe -console -game cstrike -usercon -port 27015 +maxplayers 16 +map de_dust2",
    },
  },
  cs2: {
    name: "CS2",
    appId: 730,
    tokenAppId: 730,
    disk: text("At least 60 GB of free disk space, 2 CPU cores and 2 GB of memory. More is better.", "Au moins 60 Go d'espace disque libre, 2 cœurs et 2 Go de mémoire. Plus, c'est mieux."),
    dir: "cs2-server",
    cfgDir: "game/csgo/cfg",
    start: {
      linux: "cd ~/cs2-server/game\n./cs2.sh -dedicated -usercon -port 27015 -maxplayers 10 +game_alias competitive +map de_dust2",
      windows: "cd C:\\cs2-server\\game\\bin\\win64\ncs2.exe -dedicated -usercon -port 27015 -maxplayers 10 +game_alias competitive +map de_dust2",
    },
  },
};

const winPath = (p: string) => p.replaceAll("/", "\\");

export function setupGuide(game: DocGame, os: DocOs): GuideStep[] {
  const f = FACTS[game];
  const linux = os === "linux";
  const root = linux ? `~/${f.dir}` : `C:\\${f.dir}`;
  const install = linux
    ? `steamcmd +force_install_dir ~/${f.dir} +login anonymous +app_update ${f.appId} validate +quit`
    : `cd C:\\steamcmd\nsteamcmd.exe +force_install_dir C:\\${f.dir} +login anonymous +app_update ${f.appId} validate +quit`;
  const cfgFile = linux ? `${root}/${f.cfgDir}/server.cfg` : `${root}\\${winPath(f.cfgDir)}\\server.cfg`;

  const steps: GuideStep[] = [
    {
      title: text("Check what you need", "Vérifier ce qu'il faut"),
      body: [
        f.disk,
        linux
          ? text("These commands are for Ubuntu or Debian. Use a normal user, not root, to run the server.", "Ces commandes sont pour Ubuntu ou Debian. Lancez le serveur avec un utilisateur normal, pas root.")
          : text("Any 64-bit Windows works. You do not need to own the game to run its server.", "N'importe quel Windows 64 bits convient. Pas besoin de posséder le jeu pour lancer son serveur."),
      ],
    },
    linux
      ? {
          title: text("Install SteamCMD", "Installer SteamCMD"),
          body: [text("SteamCMD is Valve's tool to download game servers. On Ubuntu:", "SteamCMD est l'outil de Valve pour télécharger les serveurs de jeu. Sur Ubuntu :")],
          code: { value: "sudo add-apt-repository multiverse\nsudo dpkg --add-architecture i386\nsudo apt update\nsudo apt install steamcmd lib32gcc-s1 lib32stdc++6" },
        }
      : {
          title: text("Install SteamCMD", "Installer SteamCMD"),
          body: [text("SteamCMD is Valve's tool to download game servers. Download the zip and extract it to C:\\steamcmd.", "SteamCMD est l'outil de Valve pour télécharger les serveurs de jeu. Téléchargez le zip et extrayez-le dans C:\\steamcmd.")],
          link: { href: "https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip", label: "steamcmd.zip" },
        },
    {
      title: text(`Download the ${f.name} server`, `Télécharger le serveur ${f.name}`),
      body: [text("No Steam account is needed. If the download stops, run the same command again.", "Aucun compte Steam n'est nécessaire. Si le téléchargement s'arrête, relancez la même commande.")],
      code: { value: install },
    },
  ];

  if (game === "cs2" && linux) {
    steps.push({
      title: text("Link the Steam library", "Lier la bibliothèque Steam"),
      body: [text("CS2 looks for this file in your home folder. Do it once.", "CS2 cherche ce fichier dans votre dossier personnel. À faire une seule fois.")],
      code: { value: "mkdir -p ~/.steam/sdk64\nln -sf ~/.local/share/Steam/steamcmd/linux64/steamclient.so ~/.steam/sdk64/steamclient.so" },
    });
  }

  steps.push(
    {
      title: text("Write server.cfg", "Écrire server.cfg"),
      body: [
        text("Create this file. Choose a long RCON password: whoever has it controls the server.", "Créez ce fichier. Choisissez un long mot de passe RCON : qui le possède contrôle le serveur."),
        text("sv_lan 1 is for a LAN. Put 0 for a server on the internet.", "sv_lan 1 est pour une LAN. Mettez 0 pour un serveur sur internet."),
        ...(game === "cs2"
          ? [
              text(
                "The game mode loads its own settings after server.cfg. To change its rules (round time, money…), put them in gamemode_competitive_server.cfg, in the same folder.",
                "Le mode de jeu charge ses propres réglages après server.cfg. Pour changer ses règles (durée des rounds, argent…), mettez-les dans gamemode_competitive_server.cfg, dans le même dossier.",
              ),
            ]
          : []),
      ],
      code: { file: cfgFile, value: 'hostname "My server"\nrcon_password "change-this-long-password"\nsv_password ""\nsv_lan 1' },
    },
    {
      title: text("Start the server", "Lancer le serveur"),
      body: [
        text("Keep this window open: closing it stops the server.", "Gardez cette fenêtre ouverte : la fermer arrête le serveur."),
        ...(linux ? [text("To leave it running after you disconnect, start it inside screen or tmux.", "Pour le laisser tourner après votre déconnexion, lancez-le dans screen ou tmux.")] : []),
      ],
      code: { value: f.start[os] },
    },
    {
      title: text("Join it", "Le rejoindre"),
      body: [text("In the game, open the console and type this with your server's IP address.", "Dans le jeu, ouvrez la console et tapez ceci avec l'adresse IP de votre serveur.")],
      code: { value: "connect 192.168.1.50:27015" },
    },
    {
      title: text("On the internet only: login token and ports", "Sur internet uniquement : jeton et ports"),
      body: [
        text(
          `Create a login token (GSLT) with app ID ${f.tokenAppId} and add +sv_setsteamaccount YOUR_TOKEN to the start command. Use one token per server and keep it secret.`,
          `Créez un jeton de connexion (GSLT) avec l'app ID ${f.tokenAppId} et ajoutez +sv_setsteamaccount VOTRE_JETON à la commande de lancement. Un jeton par serveur, à garder secret.`,
        ),
        text(
          "Open UDP port 27015 for the players. RCON uses TCP port 27015: open it only for the address of this panel. UDP 27020 is for GOTV / SourceTV, if you use it.",
          "Ouvrez le port UDP 27015 pour les joueurs. Le RCON utilise le port TCP 27015 : ouvrez-le uniquement pour l'adresse de ce panel. L'UDP 27020 sert à GOTV / SourceTV, si vous l'utilisez.",
        ),
      ],
      link: { href: "https://steamcommunity.com/dev/managegameservers", label: "steamcommunity.com/dev/managegameservers" },
    },
    {
      title: text("Update it", "Le mettre à jour"),
      body: [
        text(
          "After a game update, players cannot join an old server. Stop it, run the download command again, and start it.",
          "Après une mise à jour du jeu, les joueurs ne peuvent plus rejoindre un ancien serveur. Arrêtez-le, relancez la commande de téléchargement, puis redémarrez-le.",
        ),
      ],
      code: { value: install.replace(" validate", "") },
    },
  );
  return steps;
}
