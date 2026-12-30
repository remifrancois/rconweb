import { defineGame } from "./module.js";
import { gbxAdminCommands, gbxCommands, gbxQuick, gbxShared } from "./tmf.js";

/** Trackmania (2020). ManiaPlanet servers (TrackMania 2, ShootMania) have the same methods and work with this module. */
export const tm2020 = defineGame({
  ...gbxShared,
  id: "tm2020",
  name: "Trackmania (2020)",
  short: "TM",
  // The training maps come with the server; the official campaigns change every season.
  maps: Array.from({ length: 25 }, (_, i) => `Training_-_${String(i + 1).padStart(2, "0")}`),
  quick: { ...gbxQuick, restart: ["RestartMap"] },
  commands: [
    ...gbxCommands,
    "NextMap", "RestartMap", "GetCurrentMapInfo", "GetNextMapInfo", "GetMapList 100 0", "ChooseNextMap", "JumpToMapIndex", "SetNextMapIndex",
    "AddMap", "InsertMap", "RemoveMap", "GetScriptName", "GetModeScriptInfo", "GetModeScriptSettings", "GetServerPlanets",
  ],
  adminCommands: [
    ...gbxAdminCommands,
    // Scripts.
    "setscriptname", "setmodescripttext", "setmodescriptsettings", "setmodescriptsettingsandcommands", "sendmodescriptcommands", "setmodescriptvariables",
    "triggermodescriptevent", "triggermodescripteventarray", "setserverplugin", "setserverpluginvariables", "triggerserverpluginevent", "triggerserverplugineventarray",
    "setscriptcloudvariables", "sendopenlinktologin", "sendopenlinktoid", "customizequitdialog",
  ],
});
