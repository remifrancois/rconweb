import path from "node:path";
import { STEAM_APP_IDS, type AgentInstanceConfig, type AgentGameId } from "@rcon/shared";
import { splitExtraArgs } from "./validation.js";

export interface LaunchCommand {
  /** Relative to the instance dir (e.g. "./hlds_run"). Resolved to an absolute path at spawn time. */
  command: string;
  args: string[];
}

const isWindows = (platform: NodeJS.Platform) => platform === "win32";

/** Binary path (relative to the instance dir) used both to launch and to detect "installed". */
export function serverBinary(game: AgentGameId, platform: NodeJS.Platform): string {
  const win = isWindows(platform);
  switch (game) {
    case "cs16":
      return win ? "hlds.exe" : "./hlds_run";
    case "css":
      return win ? "srcds.exe" : "./srcds_run";
    case "cs2":
      return win ? "game\\bin\\win64\\cs2.exe" : "game/bin/linuxsteamrt64/cs2";
  }
}

/** Builds the dedicated server command line. Never goes through a shell. */
export function buildLaunchCommand(cfg: AgentInstanceConfig, platform: NodeJS.Platform): LaunchCommand {
  const win = isWindows(platform);
  const command = serverBinary(cfg.game, platform);
  const p = String(cfg.port);
  const n = String(cfg.maxPlayers);
  let args: string[];
  switch (cfg.game) {
    case "cs16":
      args = win
        ? ["-console", "-game", "cstrike", "-port", p, "+maxplayers", n, "+map", cfg.map]
        : ["-game", "cstrike", "-console", "-port", p, "+maxplayers", n, "+map", cfg.map];
      break;
    case "css":
      args = win
        ? ["-console", "-game", "cstrike", "-usercon", "-port", p, "+maxplayers", n, "+map", cfg.map]
        : ["-game", "cstrike", "-console", "-usercon", "-port", p, "+maxplayers", n, "+map", cfg.map];
      break;
    case "cs2":
      args = ["-dedicated", "-usercon", "-port", p, "-maxplayers", n, "+map", cfg.map];
      break;
  }
  if (cfg.gslt && cfg.game !== "cs16") args.push("+sv_setsteamaccount", cfg.gslt);
  args.push(...splitExtraArgs(cfg.extraArgs));
  return { command, args };
}

/** Absolute executable path for a launch command (relative to the instance dir). */
export function resolveExecutable(instanceDir: string, cmd: LaunchCommand, platform: NodeJS.Platform): string {
  const p = isWindows(platform) ? path.win32 : path.posix;
  return p.resolve(instanceDir, cmd.command);
}

/** SteamCMD arguments for installing/updating an instance (anonymous login). */
export function buildSteamcmdArgs(game: AgentGameId, installDir: string, validate: boolean): string[] {
  const args = ["+force_install_dir", installDir, "+login", "anonymous"];
  if (game === "cs16") args.push("+app_set_config", "90", "mod", "cstrike");
  args.push("+app_update", String(STEAM_APP_IDS[game]));
  if (validate) args.push("validate");
  args.push("+quit");
  return args;
}
