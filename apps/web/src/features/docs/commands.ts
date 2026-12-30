/**
 * Command appendix. Names, defaults and behaviour come from console dumps of the two games:
 * CS2 from SteamDatabase/GameTracking-CS2 (DumpSource2), CS:Source from dgibbs64/Valve-Server-cvarlist.
 */
import { text, type DocGame, type Text } from "./types";

export interface DocCommand {
  /** What to type, with <placeholders>. The first word is the command name. */
  usage: string;
  /** Default of a setting. Absent for commands (and for settings that are empty by default). */
  def?: string;
  help: Text;
  /** Only works with sv_cheats 1. */
  cheat?: true;
}
export interface DocGroup {
  id: string;
  title: Text;
  note?: Text;
  commands: DocCommand[];
}

const c = (usage: string, def: string | null, en: string, fr: string): DocCommand => ({ usage, ...(def === null ? {} : { def }), help: text(en, fr) });
const cheat = (usage: string, def: string | null, en: string, fr: string): DocCommand => ({ ...c(usage, def, en, fr), cheat: true });

const T = {
  info: text("Find your way", "S'y retrouver"),
  server: text("Server", "Serveur"),
  maps: text("Maps", "Maps"),
  match: text("Match and rounds", "Match et rounds"),
  money: text("Money and buying", "Argent et achats"),
  teams: text("Teams and players", "Équipes et joueurs"),
  bans: text("Kick and ban", "Expulsion et bannissement"),
  bots: text("Bots", "Bots"),
  tv: text("Recording (GOTV / SourceTV)", "Enregistrement (GOTV / SourceTV)"),
  practice: text("Practice", "Entraînement"),
  logs: text("Logs", "Logs"),
};

/** Same meaning in both games. */
const INFO = [
  c("status", null, "Map, connected players and their user ids", "Map, joueurs connectés et leurs identifiants (userid)"),
  c("cvarlist", null, "List every command and setting of the server", "Lister toutes les commandes et réglages du serveur"),
  c("find <text>", null, "Search commands by name or help text", "Chercher une commande par son nom ou son aide"),
  c("help <command>", null, "Show the help of one command", "Afficher l'aide d'une commande"),
];
const SERVER = [
  c('hostname "<name>"', null, "Name shown in the server browser", "Nom affiché dans la liste des serveurs"),
  c('rcon_password "<password>"', null, "Password for remote control (this panel uses it)", "Mot de passe de contrôle à distance (utilisé par ce panel)"),
  c('sv_password "<password>"', null, 'Password to join. "" makes the server open', 'Mot de passe pour rejoindre. "" ouvre le serveur à tous'),
  c("sv_lan <0|1>", "0", "1 = LAN only: not listed on the internet, no Steam authentication", "1 = LAN uniquement : non listé sur internet, sans authentification Steam"),
  c("sv_cheats <0|1>", "0", "1 allows cheat commands. Keep 0 for real games", "1 autorise les commandes de triche. Gardez 0 pour les vraies parties"),
  c("sv_visiblemaxplayers <n>", "-1", "Slot count shown to players. -1 = the real one", "Nombre de places affiché aux joueurs. -1 = le vrai"),
  c("exec <file.cfg>", null, "Run a file from the cfg folder", "Exécuter un fichier du dossier cfg"),
  c("say <message>", null, "Write in the game chat as the server", "Écrire dans le chat du jeu en tant que serveur"),
  c("quit", null, "Stop the server", "Arrêter le serveur"),
];
const TEAMS = [
  c("mp_autoteambalance <0|1>", "1", "Balance the teams automatically", "Équilibrer les équipes automatiquement"),
  c("mp_limitteams <n>", "2", "How many more players one team may have. 0 = no limit", "Écart de joueurs autorisé entre les équipes. 0 = sans limite"),
  c("mp_friendlyfire <0|1>", "0", "1 = teammates can hurt each other", "1 = les coéquipiers peuvent se blesser"),
  c("sv_alltalk <0|1>", "0", "1 = both teams hear each other's voice chat", "1 = les deux équipes s'entendent en vocal"),
  c("mp_autokick <0|1>", "1", "Kick idle players and team killers", "Expulser les joueurs inactifs et les team killers"),
];
const BOTS = [
  c("bot_add", null, "Add a bot. Also bot_add_ct and bot_add_t", "Ajouter un bot. Aussi bot_add_ct et bot_add_t"),
  c("bot_kick", null, "Remove all bots. Add a name to remove one", "Retirer tous les bots. Ajoutez un nom pour en retirer un seul"),
];
const BOT_DIFFICULTY = c("bot_difficulty <0-3>", "1", "0 easy, 1 normal, 2 hard, 3 expert. Applies to bots that join afterwards", "0 facile, 1 normal, 2 difficile, 3 expert. S'applique aux bots qui arrivent ensuite");
const TV_RECORD = [
  c("tv_record <name>", null, "Start recording a demo", "Commencer l'enregistrement d'une démo"),
  c("tv_stoprecord", null, "Stop recording", "Arrêter l'enregistrement"),
  c("tv_autorecord <0|1>", "0", "Record every game", "Enregistrer toutes les parties"),
];
const TV_ENABLE = c("tv_enable <0|1>", "0", "Turn the TV on. Takes effect at the next map load", "Activer la TV. Pris en compte au prochain chargement de map");

const CSS: DocGroup[] = [
  { id: "info", title: T.info, commands: [...INFO, c("users", null, "Players with their user ids", "Joueurs avec leurs identifiants (userid)")] },
  {
    id: "server",
    title: T.server,
    commands: [
      ...SERVER,
      c('sv_downloadurl "<url>"', null, "Web address where players download custom maps faster (FastDL)", "Adresse web où les joueurs téléchargent plus vite les maps custom (FastDL)"),
      c("sv_rcon_maxfailures <n>", "10", "Wrong RCON passwords allowed before the address is banned", "Mauvais mots de passe RCON tolérés avant de bannir l'adresse"),
    ],
  },
  {
    id: "maps",
    title: T.maps,
    commands: [
      c("maps *", null, "List the maps installed on the server", "Lister les maps installées sur le serveur"),
      c("changelevel <map>", null, "Change map and keep the players connected", "Changer de map en gardant les joueurs connectés"),
      c("map <map>", null, "Load a map from scratch: players are disconnected", "Charger une map de zéro : les joueurs sont déconnectés"),
      c("nextlevel <map>", null, "Map to load when this one ends", "Map à charger à la fin de celle-ci"),
      c('mapcyclefile "<file>"', null, "File with the map rotation", "Fichier de rotation des maps"),
    ],
  },
  {
    id: "match",
    title: T.match,
    commands: [
      c("mp_restartgame <seconds>", null, "Restart the game after this delay. Scores go back to 0", "Relancer la partie après ce délai. Les scores repartent à 0"),
      c("mp_timelimit <minutes>", "0", "Time per map. 0 = no limit", "Durée par map. 0 = sans limite"),
      c("mp_maxrounds <n>", "0", "Rounds per map. 0 = no limit", "Rounds par map. 0 = sans limite"),
      c("mp_winlimit <n>", "0", "Rounds a team must win to end the map. 0 = no limit", "Rounds à gagner pour finir la map. 0 = sans limite"),
      c("mp_roundtime <minutes>", "2", "Length of a round", "Durée d'un round"),
      c("mp_freezetime <seconds>", "6", "Time players cannot move at round start", "Temps d'immobilité au début du round"),
      c("mp_c4timer <seconds>", "45", "Time before the bomb explodes", "Temps avant l'explosion de la bombe"),
      c("mp_round_restart_delay <seconds>", "2", "Pause between two rounds", "Pause entre deux rounds"),
      c("sv_pausable <0|1>", "0", "Allow the game to be paused", "Autoriser la mise en pause"),
      c("pause", null, "Pause or resume (needs sv_pausable 1)", "Mettre en pause ou reprendre (nécessite sv_pausable 1)"),
    ],
  },
  {
    id: "money",
    title: T.money,
    commands: [
      c("mp_startmoney <amount>", "800", "Money at the start of the game", "Argent en début de partie"),
      c("mp_buytime <minutes>", "1", "Time to buy after round start. In minutes: 0.25 = 15 seconds", "Temps d'achat après le début du round. En minutes : 0.25 = 15 secondes"),
    ],
  },
  {
    id: "teams",
    title: T.teams,
    commands: [
      ...TEAMS,
      c("mp_allowspectators <0|1>", null, "Allow spectators", "Autoriser les spectateurs"),
      c("mp_forcecamera <0|1>", "1", "1 = dead players only watch their team", "1 = les morts ne regardent que leur équipe"),
      c("mp_tkpunish <0|1>", "0", "Punish team killers in the next round", "Punir les team killers au round suivant"),
      c("mp_flashlight <0|1>", null, "Allow the flashlight", "Autoriser la lampe torche"),
    ],
  },
  {
    id: "bans",
    title: T.bans,
    note: text("Get the user id with status.", "Trouvez le userid avec status."),
    commands: [
      c('kickid <userid> "<reason>"', null, "Kick a player by user id", "Expulser un joueur par son userid"),
      c('kick "<name>"', null, "Kick a player by name", "Expulser un joueur par son nom"),
      c("banid <minutes> <userid> kick", null, "Ban and kick. 0 minutes = for ever", "Bannir et expulser. 0 minute = définitif"),
      c("writeid", null, "Save permanent bans, otherwise a restart loses them", "Sauver les bannissements définitifs, sinon un redémarrage les efface"),
      c("listid", null, "List banned players", "Lister les joueurs bannis"),
      c("removeid <steamid>", null, "Unban a player, then use writeid", "Débannir un joueur, puis utilisez writeid"),
      c("addip <minutes> <ip>", null, "Ban an IP address, then use writeip", "Bannir une adresse IP, puis utilisez writeip"),
      c("removeip <ip>", null, "Unban an IP address, then use writeip", "Débannir une adresse IP, puis utilisez writeip"),
    ],
  },
  {
    id: "bots",
    title: T.bots,
    commands: [
      ...BOTS,
      c("bot_quota <n>", "0", "Number of bots", "Nombre de bots"),
      c("bot_quota_mode <normal|fill|match>", "normal", "fill = bots leave as players join", "fill = les bots partent quand des joueurs arrivent"),
      BOT_DIFFICULTY,
      c("bot_join_after_player <0|1>", "1", "Bots wait for a first player", "Les bots attendent un premier joueur"),
      c("bot_knives_only", null, "Bots use knives only. bot_all_weapons to undo", "Bots au couteau uniquement. bot_all_weapons pour annuler"),
      c("bot_pistols_only", null, "Bots use pistols only. bot_all_weapons to undo", "Bots au pistolet uniquement. bot_all_weapons pour annuler"),
    ],
  },
  { id: "tv", title: T.tv, commands: [TV_ENABLE, ...TV_RECORD, c("tv_delay <seconds>", "30", "Delay of the broadcast", "Décalage de la diffusion")] },
  {
    id: "practice",
    title: T.practice,
    commands: [
      c("sv_gravity <n>", "800", "Gravity. Lower = higher jumps", "Gravité. Plus bas = sauts plus hauts"),
      cheat("bot_stop <0|1>", "0", "Freeze the bots", "Figer les bots"),
      cheat("bot_kill", null, "Kill all bots", "Tuer tous les bots"),
    ],
  },
  {
    id: "logs",
    title: T.logs,
    note: text("The Live logs switch of a server sends these for you.", "Le bouton Logs en direct d'un serveur les envoie pour vous."),
    commands: [
      c("log <on|off>", null, "Turn logging on or off", "Activer ou couper les logs"),
      c("logaddress_add <ip:port>", null, "Send the log to this address", "Envoyer les logs à cette adresse"),
      c("logaddress_delall", null, "Stop sending the log everywhere", "Ne plus envoyer les logs nulle part"),
    ],
  },
];

const CS2: DocGroup[] = [
  { id: "info", title: T.info, commands: INFO },
  {
    id: "server",
    title: T.server,
    commands: [...SERVER, c("sv_hibernate_when_empty <0|1>", "1", "Sleep when nobody is connected", "Mise en veille quand personne n'est connecté")],
  },
  {
    id: "maps",
    title: text("Maps and game modes", "Maps et modes de jeu"),
    note: text("A game mode applies at the next map change.", "Un mode de jeu s'applique au prochain changement de map."),
    commands: [
      c("maps *", null, "List the maps installed on the server", "Lister les maps installées sur le serveur"),
      c("changelevel <map>", null, "Change map and keep the players connected", "Changer de map en gardant les joueurs connectés"),
      c("map <map>", null, "Load a map", "Charger une map"),
      c("host_workshop_map <id>", null, "Download and play a Steam Workshop map", "Télécharger et jouer une map du Workshop Steam"),
      c("host_workshop_collection <id>", null, "Use a Workshop collection as the map list", "Utiliser une collection du Workshop comme liste de maps"),
      c("ds_workshop_listmaps", null, "List the Workshop maps on the server", "Lister les maps du Workshop présentes sur le serveur"),
      c("ds_workshop_changelevel <map>", null, "Change to one of these Workshop maps", "Passer sur une de ces maps du Workshop"),
      c("game_alias <mode>", null, "Game mode by name: competitive, wingman, casual, deathmatch, custom", "Mode de jeu par son nom : competitive, wingman, casual, deathmatch, custom"),
      c("game_type <n>", "0", "Game mode by number, with game_mode. Competitive is 0 and 1", "Mode de jeu par numéro, avec game_mode. Compétitif : 0 et 1"),
      c("game_mode <n>", "1", "See game_type", "Voir game_type"),
    ],
  },
  {
    id: "match",
    title: T.match,
    note: text("Defaults are the engine's. The game mode's own cfg changes many of them at map load.", "Valeurs par défaut du moteur. Le cfg du mode de jeu en change beaucoup au chargement de la map."),
    commands: [
      c("mp_restartgame <seconds>", null, "Restart the game after this delay. Scores go back to 0", "Relancer la partie après ce délai. Les scores repartent à 0"),
      c("mp_warmup_start", null, "Start the warmup", "Lancer l'échauffement"),
      c("mp_warmup_end", null, "End the warmup and start the game", "Finir l'échauffement et lancer la partie"),
      c("mp_warmuptime <seconds>", "30", "Length of the warmup", "Durée de l'échauffement"),
      c("mp_warmup_pausetimer <0|1>", "0", "1 = endless warmup", "1 = échauffement sans fin"),
      c("mp_pause_match", null, "Pause at the next freeze time", "Mettre en pause au prochain freeze time"),
      c("mp_unpause_match", null, "Resume the match", "Reprendre le match"),
      c("mp_maxrounds <n>", "0", "Rounds per match. 24 in competitive", "Rounds par match. 24 en compétitif"),
      c("mp_halftime <0|1>", "0", "Switch sides at half-time", "Changer de côté à la mi-temps"),
      c("mp_match_can_clinch <0|1>", "1", "End as soon as a team cannot be caught", "Finir dès qu'une équipe ne peut plus être rattrapée"),
      c("mp_overtime_enable <0|1>", "0", "Play overtime on a tie", "Jouer des prolongations en cas d'égalité"),
      c("mp_overtime_maxrounds <n>", "6", "Rounds per overtime", "Rounds par prolongation"),
      c("mp_roundtime_defuse <minutes>", "0", "Length of a round on bomb maps. 0 = use mp_roundtime", "Durée d'un round sur les maps à bombe. 0 = utilise mp_roundtime"),
      c("mp_roundtime <minutes>", "5", "Length of a round", "Durée d'un round"),
      c("mp_freezetime <seconds>", "6", "Time players cannot move at round start", "Temps d'immobilité au début du round"),
      c("mp_round_restart_delay <seconds>", "7", "Pause between two rounds", "Pause entre deux rounds"),
      c("mp_backup_restore_load_file <file>", null, "Go back to a saved round", "Revenir à un round sauvegardé"),
    ],
  },
  {
    id: "money",
    title: T.money,
    commands: [
      c("mp_startmoney <amount>", "800", "Money at the start of a half", "Argent en début de mi-temps"),
      c("mp_maxmoney <amount>", "16000", "Most money a player can have", "Argent maximum d'un joueur"),
      c("mp_afterroundmoney <amount>", "0", "Extra money for everybody after each round", "Argent en plus pour tous après chaque round"),
      c("mp_buytime <seconds>", "90", "Time to buy after round start. In seconds, unlike CS: Source", "Temps d'achat après le début du round. En secondes, contrairement à CS: Source"),
      c("mp_buy_anywhere <0-3>", "0", "Buy outside the buy zone: 1 everybody, 2 T, 3 CT", "Acheter hors de la zone : 1 tous, 2 T, 3 CT"),
      c("mp_free_armor <0-2>", "0", "Free armour: 1 kevlar, 2 kevlar and helmet", "Armure offerte : 1 gilet, 2 gilet et casque"),
    ],
  },
  {
    id: "teams",
    title: T.teams,
    commands: [
      ...TEAMS,
      c("mp_swapteams", null, "Swap CT and T, and restart", "Échanger CT et T, et relancer"),
      c("mp_scrambleteams", null, "Mix the teams, and restart", "Mélanger les équipes, et relancer"),
      c("mp_solid_teammates <0-2>", "1", "0 = walk through teammates", "0 = traverser ses coéquipiers"),
      c("mp_team_timeout_max <n>", "1", "Timeouts per team", "Temps morts par équipe"),
      c("mp_respawn_on_death_ct <0|1>", "0", "CT come back to life. mp_respawn_on_death_t for the other team", "Les CT réapparaissent. mp_respawn_on_death_t pour l'autre équipe"),
    ],
  },
  {
    id: "bans",
    title: T.bans,
    note: text(
      "Get the user id with status. The old ban commands (banid, writeid, addip…) are marked developer-only in current CS2 builds, so a normal server may ignore them: use an admin plugin to ban.",
      "Trouvez le userid avec status. Les anciennes commandes de bannissement (banid, writeid, addip…) sont réservées aux développeurs dans les versions actuelles de CS2, un serveur normal peut donc les ignorer : utilisez un plugin d'administration pour bannir.",
    ),
    commands: [
      c('kickid <userid> "<reason>"', null, "Kick a player by user id", "Expulser un joueur par son userid"),
      c('kick "<name>"', null, "Kick a player by name", "Expulser un joueur par son nom"),
    ],
  },
  {
    id: "bots",
    title: T.bots,
    commands: [
      ...BOTS,
      c("bot_quota <n>", "10", "Number of bots", "Nombre de bots"),
      c("bot_quota_mode <normal|fill>", "normal", "fill = bots leave as players join", "fill = les bots partent quand des joueurs arrivent"),
      BOT_DIFFICULTY,
    ],
  },
  { id: "tv", title: T.tv, commands: [TV_ENABLE, ...TV_RECORD, c("tv_delay <seconds>", "120", "Delay of the broadcast", "Décalage de la diffusion")] },
  {
    id: "practice",
    title: T.practice,
    commands: [
      c("sv_grenade_trajectory_prac_pipreview <0|1>", "0", "Show where a grenade will land", "Montrer où une grenade va tomber"),
      c("sv_showimpacts <0-3>", "0", "Show bullet impacts: 1 all, 2 client, 3 server", "Montrer les impacts de balles : 1 tous, 2 client, 3 serveur"),
      c("sv_gravity <n>", "800", "Gravity. Lower = higher jumps", "Gravité. Plus bas = sauts plus hauts"),
      cheat("sv_infinite_ammo <0-2>", "0", "1 = never run out, 2 = never run out but reload", "1 = jamais à court, 2 = jamais à court mais il faut recharger"),
      cheat("bot_stop <0|1>", "0", "Freeze the bots", "Figer les bots"),
      cheat("bot_dont_shoot <0|1>", "0", "Bots do not shoot", "Les bots ne tirent pas"),
      cheat("bot_place", null, "Put a bot where you aim (in-game console only)", "Placer un bot où vous visez (console en jeu uniquement)"),
      cheat("bot_kill", null, "Kill all bots", "Tuer tous les bots"),
    ],
  },
  {
    id: "logs",
    title: T.logs,
    note: text("The Live logs switch of a server sends these for you.", "Le bouton Logs en direct d'un serveur les envoie pour vous."),
    commands: [
      c("log <on|off>", null, "Turn logging on or off", "Activer ou couper les logs"),
      c('logaddress_add_http "<url>"', null, "Send the log to this web address", "Envoyer les logs à cette adresse web"),
    ],
  },
];

export const COMMANDS: Record<DocGame, DocGroup[]> = { css: CSS, cs2: CS2 };

export const commandName = (command: DocCommand): string => command.usage.split(" ")[0]!;

/** Groups with only the commands whose usage or help contains the search text. */
export function filterCommands(groups: DocGroup[], query: string, lang: keyof Text): DocGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => ({ ...g, commands: g.commands.filter((x) => x.usage.toLowerCase().includes(q) || x.help[lang].toLowerCase().includes(q)) }))
    .filter((g) => g.commands.length > 0);
}
