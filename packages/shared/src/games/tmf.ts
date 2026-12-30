import { caps, defineGame, type GameModule } from "./module.js";

/** What every TrackMania server has over GBXRemote 2 (see apps/server/src/protocols/engines/gbx-console.ts for the syntax). */
export const gbxShared = {
  protocol: "gbx-tcp",
  query: "driver",
  family: "trackmania",
  defaultPort: 2350,
  defaultRconPort: 5000,
  rconUser: "SuperAdmin",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true, console: true,
    logs: true, quickActions: true,
  }),
  hints: ["gbx"],
  permanentBansOnly: true,
  say: 'ChatSendServerMessage "{message}"',
  // `kick`, `ban` and `map` are helpers of the driver. `ban` refuses a duration: the servers have no timed bans.
  moderation: { kick: ['kick "{guid}" "{reason}"'], ban: ['ban "{guid}" {minutes} "{reason}"'] },
} satisfies Partial<GameModule>;

export const gbxQuick = {
  changelevel: ['map "{map}"'],
  say: ['ChatSendServerMessage "{message}"'],
  password: ['SetServerPassword "{password}"'],
  shutdown: ["QuitGame"],
};

export const gbxCommands = [
  "maps", "map", "kick", "ban", "unban",
  "GetStatus", "GetVersion", "GetSystemInfo", "GetServerOptions", "GetNetworkStats", "GetPlayerList 100 0 1", "GetDetailedPlayerInfo",
  "GetCurrentRanking 100 0", "ChatSendServerMessage", "ChatSendServerMessageToLogin", "GetChatLines", "SendNotice",
  "Kick", "Ban", "UnBan", "GetBanList 100 0", "BlackList", "UnBlackList", "GetBlackList 100 0", "Ignore", "UnIgnore", "GetIgnoreList 100 0",
  "AddGuest", "RemoveGuest", "GetGuestList 100 0", "ForceSpectator", "ForcePlayerTeam", "CancelVote",
  "SetServerName", "SetServerComment", "SetServerPassword", "SetServerPasswordForSpectator", "SetMaxPlayers", "SetMaxSpectators",
  "SetCallVoteTimeOut", "SetCallVoteRatio", "SetChatTime", "SaveCurrentReplay", "SaveBlackList", "SaveGuestList", "LoadMatchSettings", "SaveMatchSettings",
  "system.listMethods", "system.methodHelp", "system.methodSignature", "StopServer", "QuitGame",
];

/** Lower case. CallVote takes a whole method call as text, so it can hide any of the others. */
export const gbxAdminCommands = [
  "quitgame", "stopserver", "startserverlan", "startserverinternet",
  "authenticate", "changeauthpassword", "setrefereepassword", "getrefereepassword",
  "callvote", "callvoteex", "internalcallvote", "system.multicall",
  // Files on the server.
  "writefile", "loadmatchsettings", "savematchsettings", "appendplaylistfrommatchsettings", "insertplaylistfrommatchsettings",
  "loadblacklist", "saveblacklist", "loadguestlist", "saveguestlist", "savecurrentreplay", "savebestghostsreplay",
  // The server account's money.
  "pay", "sendbill",
  // Raw data, pages and links opened on the players' computers.
  "tunnelsenddatatoid", "tunnelsenddatatologin", "senddisplaymanialinkpage", "senddisplaymanialinkpagetoid", "senddisplaymanialinkpagetologin",
];

/** The solo campaign, installed with every Forever server. The panel reads the server's own list with "Load". */
const CAMPAIGN = [
  "A01-Race", "A02-Race", "A03-Race", "A04-Acrobatic", "A05-Race", "A06-Obstacle", "A07-Race", "A08-Endurance",
  "A09-Race", "A10-Acrobatic", "A11-Race", "A12-Speed", "A13-Race", "A14-Race", "A15-Speed",
  "B01-Race", "B02-Race", "B03-Race", "B04-Acrobatic", "B05-Race", "B06-Obstacle", "B07-Race", "B08-Endurance",
  "B09-Acrobatic", "B10-Speed", "B11-Race", "B12-Race", "B13-Obstacle", "B14-Speed", "B15-Race",
  "C01-Race", "C02-Race", "C03-Acrobatic", "C04-Race", "C05-Endurance", "C06-Speed", "C07-Race", "C08-Obstacle",
  "C09-Race", "C10-Acrobatic", "C11-Race", "C12-Obstacle", "C13-Race", "C14-Endurance", "C15-Speed",
  "D01-Endurance", "D02-Race", "D03-Acrobatic", "D04-Race", "D05-Race", "D06-Obstacle", "D07-Race", "D08-Speed",
  "D09-Obstacle", "D10-Race", "D11-Acrobatic", "D12-Speed", "D13-Race", "D14-Endurance", "D15-Endurance",
  "E01-Obstacle", "E02-Endurance", "E03-Endurance", "E04-Obstacle", "E05-Endurance",
];

/** TrackMania Nations Forever and United Forever. The game says "challenge" for "map". */
export const tmf = defineGame({
  ...gbxShared,
  id: "tmf",
  name: "TrackMania Forever",
  short: "TMF",
  maps: CAMPAIGN,
  quick: { ...gbxQuick, restart: ["RestartChallenge"] },
  commands: [
    ...gbxCommands,
    "NextChallenge", "RestartChallenge", "GetCurrentChallengeInfo", "GetNextChallengeInfo", "GetChallengeList 100 0", "ChooseNextChallenge",
    "SetNextChallengeIndex", "AddChallenge", "InsertChallenge", "RemoveChallenge", "GetGameMode", "SetGameMode", "SetTimeAttackLimit", "GetServerCoppers",
  ],
  adminCommands: gbxAdminCommands,
});
