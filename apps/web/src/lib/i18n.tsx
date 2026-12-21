import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Tiny typed i18n, no dependency.
 *
 * - `en` is the source of truth: a nested object of strings, one namespace per area.
 * - `fr` is typed as `Messages`, so a missing (or extra) key is a TypeScript error.
 * - Keys are dot paths ("players.kick"), typed as the `TKey` union.
 * - Interpolation uses `{name}` placeholders: t("players.count", { n: 3 }).
 * - Plurals use sibling keys `<base>_one` / `<base>_other`, picked by `tp(base, n)`
 *   with `Intl.PluralRules` (French treats 0 as singular, English as plural).
 */

export type Lang = "en" | "fr";
export const LANGS: Lang[] = ["en", "fr"];
const STORAGE_KEY = "rcon.lang";

const en = {
  app: {
    unreachable: "Cannot reach the RCON Admin server: {error}",
  },
  lang: {
    label: "Interface language",
    en: "English",
    fr: "French",
  },
  roles: {
    viewer: "Viewer",
    operator: "Operator",
    admin: "Admin",
  },
  common: {
    servers: "Servers",
    all: "All",
    none: "None",
    bots_one: "{n} bot",
    bots_other: "{n} bots",
    cancel: "Cancel",
    save: "Save",
    vs: "vs",
    or: "or",
    on: "On",
    off: "Off",
    refresh: "Refresh",
    remove: "Remove",
    failed: "Failed",
  },
  nav: {
    dashboard: "Dashboard",
    matches: "Matches",
    tournaments: "Tournaments",
    lan: "LAN events",
    rank: "Rank",
    broadcast: "Broadcast",
    messages: "Messages",
    schedules: "Schedules",
    presets: "Presets",
    chat: "Chat log",
    admin: "Admin",
    agents: "Server manager",
    audit: "Audit log",
    users: "Users",
    settings: "Settings",
    roadmap: "Roadmap",
    plannedTooltip: "{label} (phase {phase})",
    signOut: "Sign out",
    live: "Live",
    reconnecting: "Reconnecting",
  },
  login: {
    mismatch: "Passwords don't match",
    setupTitle: "Create the admin account",
    title: "Sign in to RCON Admin",
    setupDescription: "First run. This account can add servers, users and run every command.",
    description: "Counter-Strike 1.6 · Source · CS2 server control",
    username: "Username",
    password: "Password",
    minLength: "At least 10 characters.",
    confirm: "Confirm password",
    createAccount: "Create account",
    signIn: "Sign in",
  },
  dashboard: {
    subtitle: "Live status of your Counter-Strike servers.",
    online: "Online",
    players: "Players",
    bots: "Bots",
    emptyTitle: "No servers yet",
    emptyText: "Add a CS 1.6, CSS or CS2 server with its RCON password.",
    addFirst: "Add your first server",
  },
  servers: {
    add: "Add server",
    offline: "Offline",
    waitingFirstQuery: "Waiting for first query…",
    join: "Join",
    joinTooltip: "Open the game and connect",
    updated: "Server updated",
    added: "Server added",
    editTitle: "Edit {name}",
    addTitle: "Add a server",
    formDescription: "The RCON password is encrypted on disk and never sent back to the browser.",
    name: "Name",
    game: "Game",
    adminPlugin: "Admin plugin",
    pluginNone: "Vanilla (no admin plugin)",
    host: "Host / IP",
    port: "Port",
    rconPort: "RCON port",
    rconPortSame: "same",
    rconPassword: "RCON password",
    rconPasswordKeep: "•••••••• (leave empty to keep)",
    rconPasswordHint: "rcon_password from server.cfg",
    group: "Group",
    groupPlaceholder: "LAN Lyon 2026, Scrims, Public…",
    notes: "Notes",
    removed: "Server removed",
    notFound: "Server not found",
    map: "Map",
    ping: "Ping",
    edit: "Edit server",
    delete: "Delete server",
    removeTitle: "Remove {name}?",
    removeText: "This removes the server and its stored RCON password from the panel. The game server itself is not touched.",
    noPassword: "No RCON password stored. Status and the public player list work; commands need the password (edit the server).",
    cs16Warning: "CS 1.6 RCON travels over UDP in clear text. Keep it on your LAN or a VPN. Bots need ZBot or POD-Bot installed.",
    logsOn: "Live logs on. Events appear within a few seconds",
    logsOff: "Live logs off",
    logsTooltip: "Sends logaddress commands so the server streams its log to the panel: chat, kill feed, score and !ready.",
    lastLine: "Last line {time}",
    noLineYet: "No line received yet",
  },
  serverTabs: {
    overview: "Overview",
    console: "Console",
    match: "Match",
    chat: "Chat",
    players: "Players",
    actions: "Quick actions",
    maps: "Maps",
    bans: "Bans",
    rank: "Rank",
  },
  matchPhase: {
    warmup: "Warmup · waiting for !ready",
    knife: "Knife round",
    "knife-choice": "Knife winner chooses side",
    live: "Live",
    halftime: "Halftime · waiting for !ready",
    paused: "Paused",
    ended: "Ended",
  },
  overview: {
    never: "never",
    secondsAgo: "{n}s ago",
    minutesAgo: "{n} min ago",
    server: "Server",
    running: "Running",
    down: "Down",
    checking: "Checking…",
    checked: "checked {ago}",
    currentMap: "Current map",
    round: "round {n}",
    pingFromPanel: "Ping from panel",
    details: "Server details",
    nameA2s: "Name (A2S)",
    address: "Address",
    slots: "Slots",
    security: "Security",
    noVac: "No VAC",
    passwordProtected: "Password",
    public: "Public",
    type: "Type",
    dedicated: "Dedicated",
    listen: "Listen",
    tags: "Tags",
    nowPlaying: "Now playing",
    openMatchTab: "Open the Match tab",
    ready: "{n}/{total} ready",
    noPanelMatch: "No panel match. Server score:",
    noKills: "No recent kills.",
    liveData: "Live data",
    liveLogs: "Live logs",
    lastLogLine: "Last log line",
    playersSeen: "Players seen in logs",
    topPlayers: "Top players on this server",
    fullRanking: "Full ranking",
    rankIntro: "Built from this server's live logs. Players can type",
    rankIntroEnd: "in chat.",
    rankChatOn: "!rank answers on",
    rankChatOff: "!rank answers off",
    rankChatToggle: "Answer !rank in chat",
  },
  match: {
    logsOff: "Live logs are off for this server. Turn them on (toggle in the header) so players can use !ready, !pause and !switch and the panel can follow the score. Without logs you can still start, force-start and end matches from here.",
    created: "Match created. Players type !ready in chat",
    presetApplied: "Preset applied",
    startTitle: "Start a match",
    startDescription: "Applies the config, sets team names and waits for every player to type",
    lastMatch: "Last match:",
    format: "Format",
    pickFormat: "Pick a format",
    builtIn: "Built-in",
    myPresets: "My presets",
    keepMap: "Keep current map",
    team1: "Team 1",
    team2: "Team 2",
    playersToReady: "Players to ready",
    serverPassword: "Server password",
    unchanged: "unchanged",
    knifeWinnerPicks: "Winner picks the side",
    knifeCs2Only: "CS2 only (needs a plugin elsewhere)",
    create: "Create match",
    mapFirst: "The panel changes the map first, waits for it to load, then applies the config.",
    quickModes: "Quick modes",
    quickModesDescription: "Apply a config right away, without a match.",
    secondHalf: "2nd half",
    ready: "Ready",
    wonKnife: "won the knife. Waiting for",
    forceStart: "Force start",
    skipToLive: "Skip to live",
    pause: "Pause",
    unpause: "Unpause",
    fixSides: "Fix sides",
    end: "End match",
    chatCommands: "Chat commands:",
    preset: "preset",
    counterTerrorists: "Counter-Terrorists",
    terrorists: "Terrorists",
    player: "Player",
    noPlayerSeen: "No player seen in the logs yet.",
    killFeed: "Kill feed",
    killsAppear: "Kills appear here when logs are on.",
  },
  console: {
    you: "you",
    failed: "Command failed",
    header: "Console · shared live with everyone on this server",
    clear: "Clear",
    emptyBefore: "Type a command below, e.g.",
    emptyAfter: "↑/↓ browse history, Tab completes.",
    placeholder: "rcon command…",
    viewerPlaceholder: "Viewers can't send commands",
    inputLabel: "RCON command",
    send: "Send",
  },
  players: {
    action: {
      kick: "Kick",
      ban: "Ban (ID)",
      banip: "Ban IP",
      mute: "Mute voice",
      unmute: "Unmute voice",
      gag: "Gag chat",
      ungag: "Ungag chat",
    },
    count_one: "{n} player",
    count_other: "{n} players",
    via: "via {source}",
    rconFailed: "RCON status failed ({error}). Showing the public A2S list: no user ids, IPs or SteamIDs, so moderation is disabled.",
    name: "Name",
    score: "Score",
    time: "Time",
    empty: "Nobody on the server.",
    connecting: "(connecting)",
    banTitle: "{vac} VAC, {game} game bans, last {days} days ago",
    gameBan: "GAME BAN",
    actionsFor: "Actions for {name}",
    actionDone: "{action}: {name}",
    userId: "User id #{id}",
    duration: "Duration (minutes, 0 = permanent)",
    perm: "Perm",
    days: "{n}d",
    minutes: "{n}m",
    reason: "Reason",
    reasonPlaceholder: "Removed by admin",
  },
  qa: {
    changelevel: { label: "Change map", description: "Load another map now.", params: { map: "Map" } },
    "workshop-map": { label: "Workshop map", description: "Download and host a Steam Workshop map by its file id.", params: { id: "Workshop id" } },
    "workshop-collection": { label: "Workshop collection", description: "Host a Steam Workshop collection as the map group.", params: { id: "Collection id" } },
    restart: { label: "Restart game", description: "Restart the round/match after N seconds (scores reset).", params: { seconds: "Delay (s)" } },
    "warmup-start": { label: "Start warmup", description: "Enter an endless warmup until you end it." },
    "warmup-end": { label: "End warmup", description: "Leave warmup and go live." },
    pause: { label: "Pause match", description: "Freeze the match at the next freeze time." },
    unpause: { label: "Unpause match", description: "Resume a paused match." },
    "swap-teams": { label: "Swap teams", description: "Swap CT and T sides." },
    say: { label: "Say", description: "Send a chat message from the console.", params: { message: "Message" } },
    "bot-add": {
      label: "Add bots",
      description: "Add N bots (CS 1.6 needs ZBot or POD-Bot installed).",
      params: { count: "Count", team: "Team" },
      options: { team_auto: "Auto" },
    },
    "bot-quota": {
      label: "Bot quota",
      description: "Keep the server filled to N bots.",
      params: { count: "Quota", mode: "Mode" },
      options: { mode_normal: "Normal", mode_fill: "Fill", mode_match: "Match" },
    },
    "bot-difficulty": {
      label: "Bot difficulty",
      description: "0 easy, 1 normal, 2 hard, 3 expert.",
      params: { level: "Difficulty" },
      options: { level_0: "Easy", level_1: "Normal", level_2: "Hard", level_3: "Expert" },
    },
    "bot-kick": { label: "Kick all bots", description: "Remove every bot and set the quota to 0." },
    "game-mode": {
      label: "Game mode",
      description: "Switch CS2 game mode. Applies on the next map load.",
      params: { mode: "Mode" },
      options: {
        mode_casual: "Casual",
        mode_competitive: "Competitive (5v5)",
        mode_wingman: "Wingman (2v2)",
        mode_deathmatch: "Deathmatch",
        mode_armsrace: "Arms Race",
      },
    },
    password: { label: "Server password", description: "Set the join password. Leave empty to remove it.", params: { password: "Password" } },
    exec: { label: "Exec config", description: "Run a .cfg file from the server cfg folder.", params: { file: "File" } },
    "meta-list": { label: "Metamod plugins", description: "List Metamod plugins and their status." },
    "meta-version": { label: "Metamod version", description: "Show the Metamod build." },
    "amxx-plugins": { label: "AMXX plugins", description: "List AMX Mod X plugins." },
    "amxx-modules": { label: "AMXX modules", description: "List AMX Mod X modules." },
    "amxx-reload-admins": { label: "Reload admins", description: "Reload users.ini / the admin database." },
    "sm-plugins": { label: "SourceMod plugins", description: "List SourceMod plugins." },
    "sm-reload": { label: "Reload SM plugin", description: "Reload one SourceMod plugin by file name.", params: { plugin: "Plugin" } },
    "sm-refresh": { label: "Refresh SM plugins", description: "Load new plugins and unload removed ones." },
    "sm-reload-admins": { label: "Reload admins", description: "Reload SourceMod admins and overrides." },
    "css-plugins": { label: "CS# plugins", description: "List CounterStrikeSharp plugins." },
    "css-plugin-restart": { label: "Restart CS# plugin", description: "Hot-reload one CounterStrikeSharp plugin.", params: { plugin: "Plugin" } },
    shutdown: { label: "Shut down server", description: "Stop the dedicated server process. It will not come back unless a supervisor restarts it." },
  },
  presetData: {
    "5v5": { name: "5v5 competitive", description: "Classic war/scrim. CS2: MR12 with overtime. CSS and 1.6: MR15, LO3." },
    "2v2": { name: "2v2 wingman", description: "CS2 Wingman rules (MR8). Use a wingman map." },
    "1v1": { name: "1v1 aim duel", description: "Short rounds, full money, no bomb. Best on aim_ maps." },
    practice: { name: "Practice / nades", description: "Cheats on, infinite money and time, respawn. For smokes, flashes and executes." },
    deathmatch: { name: "Deathmatch warmup", description: "CS2 deathmatch for warming up before a match." },
    bots: { name: "Bot training", description: "Fill the server with hard bots that join your opponents' side." },
  },
  bracketLabel: {
    upperFinal: "Upper final",
    upperSemi: "Upper semifinal {a}",
    upperQuarter: "Upper quarterfinal {a}",
    upperRound: "Upper round {a} - Match {b}",
    lowerFinal: "Lower final",
    lowerRound: "Lower round {a} - Match {b}",
    final: "Final",
    semi: "Semifinal {a}",
    quarter: "Quarterfinal {a}",
    round: "Round {a} - Match {b}",
    bye: "Round {a} - Bye",
    thirdPlace: "Third place match",
    grandFinal: "Grand final",
    grandFinalReset: "Grand final reset",
    group: "Group {a} - Round {b} - Match {c}",
  },
  actions: {
    cat: {
      match: "Match",
      bots: "Bots",
      mode: "Game mode",
      map: "Map",
      server: "Server",
      plugins: "Plugins",
    },
    run: "Run",
    confirmTitle: "{label}?",
  },
  maps: {
    found_one: "{n} map found on the server",
    found_other: "{n} maps found on the server",
    loading: "Loading {map}",
    filter: "Filter maps…",
    reload: "Reload from server",
    load: "Load maps from server",
    fromServer: "Maps reported by the server (maps *).",
    stock: "Stock maps for this game. Load the server's list to see custom maps.",
    clickToChange: "Click a map to change level.",
    current: "current",
    workshopDescription: "Host a workshop map or collection by its id (the number in the workshop URL).",
    hostMap: "Host map",
    hostCollection: "Host collection",
  },
  bans: {
    unbanned: "Unbanned {value}",
    intro: "Server ban lists",
    pluginNote: "Plugin bans stored in a database (SourceBans, SimpleAdmin) don't show here, but unban still goes through the plugin.",
    remaining: "Remaining",
    empty: "No bans.",
    permanent: "Permanent",
    minutes: "{n} min",
    unban: "Unban",
  },
  chat: {
    rawTitle: "Raw game log (since the page opened)",
    title: "In-game chat",
    rawToggle: "Raw log",
    team: "(team)",
    empty: "No chat yet. Chat is recorded when live logs are on.",
    placeholder: "Say something to all players…",
    viewerPlaceholder: "Viewers can't chat",
  },
  matchPhaseShort: {
    warmup: "Warmup",
    knife: "Knife",
    "knife-choice": "Side choice",
    live: "Live",
    halftime: "Halftime",
    paused: "Paused",
    ended: "Ended",
  },
  rank: {
    rankedPlayers: "Ranked players",
    killsRecorded: "Kills recorded",
    topWeapons: "Top weapons",
    searchPlaceholder: "Player name or SteamID, then Enter",
    sortSkill: "Sort by skill",
    sortKills: "Sort by kills",
    sortKd: "Sort by K/D",
    sortHs: "Sort by HS %",
    sortPlaytime: "Sort by playtime",
    skill: "Skill",
    roundsWon: "Rounds won",
    empty: "No stats yet. Stats are built from live logs: turn them on for your servers.",
    pageRange: "{from}–{to} of {total}",
    prevPage: "Previous page",
    nextPage: "Next page",
    rank: "Rank",
    kills: "Kills",
    deaths: "Deaths",
    assists: "Assists",
    plants: "Plants",
    defuses: "Defuses",
    playtime: "Playtime",
    lastSeen: "Last seen",
    weapons: "Weapons",
    resetDone: "Stats reset",
    pageDescription: "Player statistics from every server with live logs: kills, deaths, headshots, assists, bomb plays, rounds, weapons and an ELO-style skill. Bots and LAN ids are not ranked.",
    allServers: "All servers",
    resetServerConfirm: "Reset the stats of this server?",
    resetAllConfirm: "Reset ALL stats on every server?",
    reset: "Reset",
  },
  matches: {
    subtitle: "Matches run from the panel, newest first.",
    started: "Started",
    status: "Status",
    empty: "No match yet. Start one from a server's Match tab.",
  },
  audit: {
    subtitle: "Every command, moderation action, login and config change.",
    filter: "Filter…",
    time: "Time",
    user: "User",
    action: "Action",
    detail: "Detail",
    empty: "Nothing logged yet.",
  },
  // @@en-end
};

type Messages = { [K in keyof typeof en]: DeepString<(typeof en)[K]> };
type DeepString<T> = T extends string ? string : { [K in keyof T]: DeepString<T[K]> };

const fr: Messages = {
  app: {
    unreachable: "Impossible de joindre le serveur RCON Admin : {error}",
  },
  lang: {
    label: "Langue de l'interface",
    en: "Anglais",
    fr: "Français",
  },
  roles: {
    viewer: "Observateur",
    operator: "Opérateur",
    admin: "Admin",
  },
  common: {
    servers: "Serveurs",
    all: "Tous",
    none: "Aucun",
    bots_one: "{n} bot",
    bots_other: "{n} bots",
    cancel: "Annuler",
    save: "Enregistrer",
    vs: "contre",
    or: "ou",
    on: "Activé",
    off: "Désactivé",
    refresh: "Actualiser",
    remove: "Supprimer",
    failed: "Échec",
  },
  nav: {
    dashboard: "Tableau de bord",
    matches: "Matchs",
    tournaments: "Tournois",
    lan: "Événements LAN",
    rank: "Classement",
    broadcast: "Diffusion",
    messages: "Messages",
    schedules: "Planifications",
    presets: "Préréglages",
    chat: "Historique du chat",
    admin: "Administration",
    agents: "Gestionnaire de serveurs",
    audit: "Journal d'audit",
    users: "Utilisateurs",
    settings: "Paramètres",
    roadmap: "Feuille de route",
    plannedTooltip: "{label} (phase {phase})",
    signOut: "Se déconnecter",
    live: "En direct",
    reconnecting: "Reconnexion…",
  },
  login: {
    mismatch: "Les mots de passe ne correspondent pas",
    setupTitle: "Créer le compte administrateur",
    title: "Connexion à RCON Admin",
    setupDescription: "Premier démarrage. Ce compte peut ajouter des serveurs et des utilisateurs, et exécuter toutes les commandes.",
    description: "Contrôle de serveurs Counter-Strike 1.6 · Source · CS2",
    username: "Nom d'utilisateur",
    password: "Mot de passe",
    minLength: "10 caractères minimum.",
    confirm: "Confirmer le mot de passe",
    createAccount: "Créer le compte",
    signIn: "Se connecter",
  },
  dashboard: {
    subtitle: "État en direct de vos serveurs Counter-Strike.",
    online: "En ligne",
    players: "Joueurs",
    bots: "Bots",
    emptyTitle: "Aucun serveur pour l'instant",
    emptyText: "Ajoutez un serveur CS 1.6, CSS ou CS2 avec son mot de passe RCON.",
    addFirst: "Ajouter votre premier serveur",
  },
  servers: {
    add: "Ajouter un serveur",
    offline: "Hors ligne",
    waitingFirstQuery: "En attente de la première interrogation…",
    join: "Rejoindre",
    joinTooltip: "Lancer le jeu et se connecter",
    updated: "Serveur mis à jour",
    added: "Serveur ajouté",
    editTitle: "Modifier {name}",
    addTitle: "Ajouter un serveur",
    formDescription: "Le mot de passe RCON est chiffré sur le disque et n'est jamais renvoyé au navigateur.",
    name: "Nom",
    game: "Jeu",
    adminPlugin: "Plugin d'administration",
    pluginNone: "Vanilla (sans plugin d'administration)",
    host: "Hôte / IP",
    port: "Port",
    rconPort: "Port RCON",
    rconPortSame: "identique",
    rconPassword: "Mot de passe RCON",
    rconPasswordKeep: "•••••••• (laisser vide pour conserver)",
    rconPasswordHint: "rcon_password du server.cfg",
    group: "Groupe",
    groupPlaceholder: "LAN Lyon 2026, Scrims, Public…",
    notes: "Notes",
    removed: "Serveur supprimé",
    notFound: "Serveur introuvable",
    map: "Carte",
    ping: "Ping",
    edit: "Modifier le serveur",
    delete: "Supprimer le serveur",
    removeTitle: "Supprimer {name} ?",
    removeText: "Le serveur et son mot de passe RCON enregistré sont retirés du panel. Le serveur de jeu lui-même n'est pas modifié.",
    noPassword: "Aucun mot de passe RCON enregistré. L'état et la liste publique des joueurs fonctionnent ; les commandes nécessitent le mot de passe (modifiez le serveur).",
    cs16Warning: "Le RCON de CS 1.6 transite en UDP et en clair. Gardez-le sur votre LAN ou derrière un VPN. Les bots nécessitent ZBot ou POD-Bot.",
    logsOn: "Logs en direct activés. Les événements apparaissent en quelques secondes",
    logsOff: "Logs en direct désactivés",
    logsTooltip: "Envoie les commandes logaddress pour que le serveur transmette son log au panel : chat, kill feed, score et !ready.",
    lastLine: "Dernière ligne à {time}",
    noLineYet: "Aucune ligne reçue pour l'instant",
  },
  serverTabs: {
    overview: "Vue d'ensemble",
    console: "Console",
    match: "Match",
    chat: "Chat",
    players: "Joueurs",
    actions: "Actions rapides",
    maps: "Cartes",
    bans: "Bannissements",
    rank: "Classement",
  },
  matchPhase: {
    warmup: "Échauffement · en attente de !ready",
    knife: "Round au couteau",
    "knife-choice": "Le vainqueur du couteau choisit son camp",
    live: "En cours",
    halftime: "Mi-temps · en attente de !ready",
    paused: "En pause",
    ended: "Terminé",
  },
  overview: {
    never: "jamais",
    secondsAgo: "il y a {n} s",
    minutesAgo: "il y a {n} min",
    server: "Serveur",
    running: "En marche",
    down: "Arrêté",
    checking: "Vérification…",
    checked: "vérifié {ago}",
    currentMap: "Carte actuelle",
    round: "round {n}",
    pingFromPanel: "Ping depuis le panel",
    details: "Détails du serveur",
    nameA2s: "Nom (A2S)",
    address: "Adresse",
    slots: "Places",
    security: "Sécurité",
    noVac: "Sans VAC",
    passwordProtected: "Mot de passe",
    public: "Public",
    type: "Type",
    dedicated: "Dédié",
    listen: "Listen",
    tags: "Tags",
    nowPlaying: "En cours de jeu",
    openMatchTab: "Ouvrir l'onglet Match",
    ready: "{n}/{total} prêts",
    noPanelMatch: "Aucun match géré par le panel. Score du serveur :",
    noKills: "Aucun kill récent.",
    liveData: "Données en direct",
    liveLogs: "Logs en direct",
    lastLogLine: "Dernière ligne de log",
    playersSeen: "Joueurs vus dans les logs",
    topPlayers: "Meilleurs joueurs de ce serveur",
    fullRanking: "Classement complet",
    rankIntro: "Calculé à partir des logs en direct de ce serveur. Les joueurs peuvent taper",
    rankIntroEnd: "dans le chat.",
    rankChatOn: "Réponses à !rank activées",
    rankChatOff: "Réponses à !rank désactivées",
    rankChatToggle: "Répondre à !rank dans le chat",
  },
  match: {
    logsOff: "Les logs en direct sont désactivés pour ce serveur. Activez-les (interrupteur dans l'en-tête) pour que les joueurs puissent utiliser !ready, !pause et !switch et que le panel suive le score. Sans les logs, vous pouvez quand même lancer, forcer le démarrage et terminer les matchs d'ici.",
    created: "Match créé. Les joueurs tapent !ready dans le chat",
    presetApplied: "Préréglage appliqué",
    startTitle: "Lancer un match",
    startDescription: "Applique la config, définit les noms d'équipe et attend que chaque joueur tape",
    lastMatch: "Dernier match :",
    format: "Format",
    pickFormat: "Choisissez un format",
    builtIn: "Intégrés",
    myPresets: "Mes préréglages",
    keepMap: "Garder la carte actuelle",
    team1: "Équipe 1",
    team2: "Équipe 2",
    playersToReady: "Joueurs prêts requis",
    serverPassword: "Mot de passe du serveur",
    unchanged: "inchangé",
    knifeWinnerPicks: "Le vainqueur choisit son camp",
    knifeCs2Only: "CS2 uniquement (ailleurs, un plugin est nécessaire)",
    create: "Créer le match",
    mapFirst: "Le panel change d'abord de carte, attend son chargement, puis applique la config.",
    quickModes: "Modes rapides",
    quickModesDescription: "Appliquer une config immédiatement, sans match.",
    secondHalf: "2e mi-temps",
    ready: "Prêts",
    wonKnife: "a gagné le couteau. En attente de",
    forceStart: "Forcer le démarrage",
    skipToLive: "Passer au live",
    pause: "Pause",
    unpause: "Reprendre",
    fixSides: "Corriger les camps",
    end: "Terminer le match",
    chatCommands: "Commandes du chat :",
    preset: "préréglage",
    counterTerrorists: "Antiterroristes",
    terrorists: "Terroristes",
    player: "Joueur",
    noPlayerSeen: "Aucun joueur vu dans les logs pour l'instant.",
    killFeed: "Kill feed",
    killsAppear: "Les kills s'affichent ici quand les logs sont activés.",
  },
  console: {
    you: "vous",
    failed: "La commande a échoué",
    header: "Console · partagée en direct avec tous ceux qui suivent ce serveur",
    clear: "Effacer",
    emptyBefore: "Tapez une commande ci-dessous, par ex.",
    emptyAfter: "↑/↓ pour parcourir l'historique, Tab pour compléter.",
    placeholder: "commande rcon…",
    viewerPlaceholder: "Les observateurs ne peuvent pas envoyer de commandes",
    inputLabel: "Commande RCON",
    send: "Envoyer",
  },
  players: {
    action: {
      kick: "Expulser",
      ban: "Bannir (ID)",
      banip: "Bannir l'IP",
      mute: "Rendre muet (voix)",
      unmute: "Rétablir la voix",
      gag: "Bâillonner (chat)",
      ungag: "Rétablir le chat",
    },
    count_one: "{n} joueur",
    count_other: "{n} joueurs",
    via: "via {source}",
    rconFailed: "Échec du status RCON ({error}). Affichage de la liste publique A2S : sans user id, IP ni SteamID, la modération est donc désactivée.",
    name: "Nom",
    score: "Score",
    time: "Temps",
    empty: "Personne sur le serveur.",
    connecting: "(connexion…)",
    banTitle: "{vac} VAC, {game} bans de jeu, dernier il y a {days} jours",
    gameBan: "BAN DE JEU",
    actionsFor: "Actions pour {name}",
    actionDone: "{action} : {name}",
    userId: "User id n°{id}",
    duration: "Durée (minutes, 0 = permanent)",
    perm: "Perm.",
    days: "{n} j",
    minutes: "{n} min",
    reason: "Raison",
    reasonPlaceholder: "Retiré par un admin",
  },
  qa: {
    changelevel: { label: "Changer de carte", description: "Charger une autre carte immédiatement.", params: { map: "Carte" } },
    "workshop-map": { label: "Carte du Workshop", description: "Télécharger et héberger une carte du Steam Workshop à partir de son id.", params: { id: "Id Workshop" } },
    "workshop-collection": { label: "Collection du Workshop", description: "Héberger une collection du Steam Workshop comme groupe de cartes.", params: { id: "Id de la collection" } },
    restart: { label: "Redémarrer la partie", description: "Redémarrer le round/match après N secondes (scores remis à zéro).", params: { seconds: "Délai (s)" } },
    "warmup-start": { label: "Lancer l'échauffement", description: "Démarrer un échauffement sans fin jusqu'à ce que vous l'arrêtiez." },
    "warmup-end": { label: "Terminer l'échauffement", description: "Quitter l'échauffement et passer en live." },
    pause: { label: "Mettre le match en pause", description: "Geler le match au prochain freeze time." },
    unpause: { label: "Reprendre le match", description: "Reprendre un match en pause." },
    "swap-teams": { label: "Inverser les équipes", description: "Inverser les camps CT et T." },
    say: { label: "Say", description: "Envoyer un message dans le chat depuis la console.", params: { message: "Message" } },
    "bot-add": {
      label: "Ajouter des bots",
      description: "Ajouter N bots (CS 1.6 nécessite ZBot ou POD-Bot).",
      params: { count: "Nombre", team: "Équipe" },
      options: { team_auto: "Auto" },
    },
    "bot-quota": {
      label: "Quota de bots",
      description: "Maintenir le serveur rempli avec N bots.",
      params: { count: "Quota", mode: "Mode" },
      options: { mode_normal: "Normal", mode_fill: "Remplissage", mode_match: "Match" },
    },
    "bot-difficulty": {
      label: "Difficulté des bots",
      description: "0 facile, 1 normal, 2 difficile, 3 expert.",
      params: { level: "Difficulté" },
      options: { level_0: "Facile", level_1: "Normal", level_2: "Difficile", level_3: "Expert" },
    },
    "bot-kick": { label: "Expulser tous les bots", description: "Retirer tous les bots et mettre le quota à 0." },
    "game-mode": {
      label: "Mode de jeu",
      description: "Changer le mode de jeu CS2. Appliqué au prochain chargement de carte.",
      params: { mode: "Mode" },
      options: {
        mode_casual: "Occasionnel",
        mode_competitive: "Compétitif (5v5)",
        mode_wingman: "Wingman (2v2)",
        mode_deathmatch: "Deathmatch",
        mode_armsrace: "Course à l'armement",
      },
    },
    password: { label: "Mot de passe du serveur", description: "Définir le mot de passe de connexion. Laisser vide pour le retirer.", params: { password: "Mot de passe" } },
    exec: { label: "Exécuter une config", description: "Exécuter un fichier .cfg du dossier cfg du serveur.", params: { file: "Fichier" } },
    "meta-list": { label: "Plugins Metamod", description: "Lister les plugins Metamod et leur état." },
    "meta-version": { label: "Version de Metamod", description: "Afficher la version de Metamod." },
    "amxx-plugins": { label: "Plugins AMXX", description: "Lister les plugins AMX Mod X." },
    "amxx-modules": { label: "Modules AMXX", description: "Lister les modules AMX Mod X." },
    "amxx-reload-admins": { label: "Recharger les admins", description: "Recharger users.ini / la base des admins." },
    "sm-plugins": { label: "Plugins SourceMod", description: "Lister les plugins SourceMod." },
    "sm-reload": { label: "Recharger un plugin SM", description: "Recharger un plugin SourceMod par son nom de fichier.", params: { plugin: "Plugin" } },
    "sm-refresh": { label: "Rafraîchir les plugins SM", description: "Charger les nouveaux plugins et décharger ceux qui ont été supprimés." },
    "sm-reload-admins": { label: "Recharger les admins", description: "Recharger les admins et overrides SourceMod." },
    "css-plugins": { label: "Plugins CS#", description: "Lister les plugins CounterStrikeSharp." },
    "css-plugin-restart": { label: "Redémarrer un plugin CS#", description: "Recharger à chaud un plugin CounterStrikeSharp.", params: { plugin: "Plugin" } },
    shutdown: { label: "Arrêter le serveur", description: "Arrêter le processus du serveur dédié. Il ne redémarrera pas sauf si un superviseur le relance." },
  },
  presetData: {
    "5v5": { name: "5v5 compétitif", description: "War/scrim classique. CS2 : MR12 avec prolongations. CSS et 1.6 : MR15, LO3." },
    "2v2": { name: "2v2 wingman", description: "Règles Wingman de CS2 (MR8). Utilisez une carte wingman." },
    "1v1": { name: "Duel aim 1v1", description: "Rounds courts, argent au max, sans bombe. Idéal sur les cartes aim_." },
    practice: { name: "Entraînement / grenades", description: "Cheats activés, argent et temps infinis, respawn. Pour travailler smokes, flashs et exécutions." },
    deathmatch: { name: "Échauffement deathmatch", description: "Deathmatch CS2 pour s'échauffer avant un match." },
    bots: { name: "Entraînement contre bots", description: "Remplit le serveur de bots difficiles qui rejoignent le camp adverse." },
  },
  bracketLabel: {
    upperFinal: "Finale upper bracket",
    upperSemi: "Demi-finale upper bracket {a}",
    upperQuarter: "Quart de finale upper bracket {a}",
    upperRound: "Upper bracket tour {a} - Match {b}",
    lowerFinal: "Finale lower bracket",
    lowerRound: "Lower bracket tour {a} - Match {b}",
    final: "Finale",
    semi: "Demi-finale {a}",
    quarter: "Quart de finale {a}",
    round: "Tour {a} - Match {b}",
    bye: "Tour {a} - Exempt",
    thirdPlace: "Petite finale",
    grandFinal: "Grande finale",
    grandFinalReset: "Grande finale (revanche)",
    group: "Groupe {a} - Tour {b} - Match {c}",
  },
  actions: {
    cat: {
      match: "Match",
      bots: "Bots",
      mode: "Mode de jeu",
      map: "Carte",
      server: "Serveur",
      plugins: "Plugins",
    },
    run: "Exécuter",
    confirmTitle: "{label} ?",
  },
  maps: {
    found_one: "{n} carte trouvée sur le serveur",
    found_other: "{n} cartes trouvées sur le serveur",
    loading: "Chargement de {map}",
    filter: "Filtrer les cartes…",
    reload: "Recharger depuis le serveur",
    load: "Charger les cartes du serveur",
    fromServer: "Cartes signalées par le serveur (maps *).",
    stock: "Cartes d'origine du jeu. Chargez la liste du serveur pour voir les cartes personnalisées.",
    clickToChange: "Cliquez sur une carte pour en changer.",
    current: "actuelle",
    workshopDescription: "Héberger une carte ou une collection du Workshop à partir de son id (le nombre dans l'URL du Workshop).",
    hostMap: "Héberger la carte",
    hostCollection: "Héberger la collection",
  },
  bans: {
    unbanned: "{value} débanni",
    intro: "Listes de bannissement du serveur",
    pluginNote: "Les bans des plugins stockés en base de données (SourceBans, SimpleAdmin) n'apparaissent pas ici, mais le débannissement passe quand même par le plugin.",
    remaining: "Restant",
    empty: "Aucun bannissement.",
    permanent: "Permanent",
    minutes: "{n} min",
    unban: "Débannir",
  },
  chat: {
    rawTitle: "Log brut du jeu (depuis l'ouverture de la page)",
    title: "Chat en jeu",
    rawToggle: "Log brut",
    team: "(équipe)",
    empty: "Aucun message pour l'instant. Le chat est enregistré quand les logs en direct sont activés.",
    placeholder: "Écrire un message à tous les joueurs…",
    viewerPlaceholder: "Les observateurs ne peuvent pas écrire dans le chat",
  },
  matchPhaseShort: {
    warmup: "Échauffement",
    knife: "Couteau",
    "knife-choice": "Choix du camp",
    live: "En cours",
    halftime: "Mi-temps",
    paused: "En pause",
    ended: "Terminé",
  },
  rank: {
    rankedPlayers: "Joueurs classés",
    killsRecorded: "Kills enregistrés",
    topWeapons: "Armes les plus utilisées",
    searchPlaceholder: "Pseudo ou SteamID, puis Entrée",
    sortSkill: "Trier par niveau",
    sortKills: "Trier par kills",
    sortKd: "Trier par K/D",
    sortHs: "Trier par % HS",
    sortPlaytime: "Trier par temps de jeu",
    skill: "Niveau",
    roundsWon: "Rounds gagnés",
    empty: "Pas encore de statistiques. Elles sont calculées à partir des logs en direct : activez-les sur vos serveurs.",
    pageRange: "{from}–{to} sur {total}",
    prevPage: "Page précédente",
    nextPage: "Page suivante",
    rank: "Rang",
    kills: "Kills",
    deaths: "Morts",
    assists: "Assists",
    plants: "Bombes posées",
    defuses: "Désamorçages",
    playtime: "Temps de jeu",
    lastSeen: "Vu pour la dernière fois",
    weapons: "Armes",
    resetDone: "Statistiques réinitialisées",
    pageDescription: "Statistiques des joueurs de tous les serveurs avec logs en direct : kills, morts, headshots, assists, actions sur la bombe, rounds, armes et un niveau de type ELO. Les bots et les id LAN ne sont pas classés.",
    allServers: "Tous les serveurs",
    resetServerConfirm: "Réinitialiser les statistiques de ce serveur ?",
    resetAllConfirm: "Réinitialiser TOUTES les statistiques de tous les serveurs ?",
    reset: "Réinitialiser",
  },
  matches: {
    subtitle: "Matchs lancés depuis le panel, du plus récent au plus ancien.",
    started: "Début",
    status: "Statut",
    empty: "Aucun match pour l'instant. Lancez-en un depuis l'onglet Match d'un serveur.",
  },
  audit: {
    subtitle: "Chaque commande, action de modération, connexion et modification de configuration.",
    filter: "Filtrer…",
    time: "Date",
    user: "Utilisateur",
    action: "Action",
    detail: "Détail",
    empty: "Rien n'a encore été journalisé.",
  },
  // @@fr-end
};

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type TKey = Leaves<typeof en>;
type PluralBase<K> = K extends `${infer B}_one` ? (`${B}_other` extends TKey ? B : never) : never;
export type PluralKey = PluralBase<TKey>;
export type Vars = Record<string, string | number>;
export type TFn = (key: TKey, vars?: Vars) => string;
export type TpFn = (key: PluralKey, n: number, vars?: Vars) => string;
export type TxFn = (key: string, fallback: string, vars?: Vars) => string;

const DICTS: Record<Lang, Messages> = { en, fr };

function flatten(obj: object, prefix = "", out: Map<string, string> = new Map()): Map<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out.set(prefix + k, v);
    else if (v && typeof v === "object") flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}

const FLAT: Record<Lang, Map<string, string>> = { en: flatten(DICTS.en), fr: flatten(DICTS.fr) };

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function translate(lang: Lang, key: TKey, vars?: Vars): string {
  return interpolate(FLAT[lang].get(key) ?? FLAT.en.get(key) ?? key, vars);
}

/**
 * Lookup for keys built from data ids (quick action ids, preset ids...). Returns the
 * fallback (usually the text the server sent) when the dictionary has no entry.
 */
export function translateDynamic(lang: Lang, key: string, fallback: string, vars?: Vars): string {
  const s = FLAT[lang].get(key) ?? FLAT.en.get(key);
  return s === undefined ? fallback : interpolate(s, vars);
}

export function translatePlural(lang: Lang, key: PluralKey, n: number, vars?: Vars): string {
  const form = new Intl.PluralRules(lang).select(n) === "one" ? "one" : "other";
  return translate(lang, `${key}_${form}` as TKey, { n, ...vars });
}

function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "fr") return stored;
  } catch {
    /* storage unavailable */
  }
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
}

/** Language currently selected, for code outside React (toasts fired from lib/). */
let currentLang: Lang = detectLang();
export const getLang = (): Lang => currentLang;
export const tGlobal: TFn = (key, vars) => translate(currentLang, key, vars);

type DateInput = Date | string | number;
const toDate = (d: DateInput) => (d instanceof Date ? d : new Date(d));

export function formatDate(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleDateString(lang, opts);
}
export function formatTime(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleTimeString(lang, opts);
}
export function formatDateTime(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleString(lang, opts);
}
export function formatNumber(lang: Lang, n: number, opts?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(lang, opts);
}

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: TFn;
  tp: TpFn;
  tx: TxFn;
  formatDate: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatTime: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (n: number, opts?: Intl.NumberFormatOptions) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang);

  const setLang = useCallback((l: Lang) => {
    currentLang = l;
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    currentLang = lang;
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: (key, vars) => translate(lang, key, vars),
      tp: (key, n, vars) => translatePlural(lang, key, n, vars),
      tx: (key, fallback, vars) => translateDynamic(lang, key, fallback, vars),
      formatDate: (d, opts) => formatDate(lang, d, opts),
      formatTime: (d, opts) => formatTime(lang, d, opts),
      formatDateTime: (d, opts) => formatDateTime(lang, d, opts),
      formatNumber: (n, opts) => formatNumber(lang, n, opts),
    }),
    [lang, setLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useT must be used inside <I18nProvider>");
  return ctx;
}
