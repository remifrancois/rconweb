import fs from "node:fs";
import path from "node:path";
import type { AgentGameId } from "@rcon/shared";
import { badRequest, HttpError, notFound } from "./errors.js";

export const MAX_FILE_BYTES = 1024 * 1024;
export const TEXT_EXTENSIONS = new Set([".cfg", ".txt", ".ini"]);

/** Game content dir relative to the instance install dir. API file paths are relative to it. */
export function gameSubdir(game: AgentGameId): string[] {
  return game === "cs2" ? ["game", "csgo"] : ["cstrike"];
}

/** Single files allowed at the root of the game dir (besides everything under cfg/). */
export function allowedRootFiles(game: AgentGameId): string[] {
  return game === "cs2" ? ["gamemodes_server.txt"] : ["mapcycle.txt", "motd.txt"];
}

/** Absolute install dir of an instance, guaranteed to be a direct child of instancesRoot. */
export function instanceDir(instancesRoot: string, id: string): string {
  const root = path.resolve(instancesRoot);
  const dir = path.resolve(root, id);
  if (path.dirname(dir) !== root || path.basename(dir) !== id) throw badRequest("invalid instance id");
  return dir;
}

export function gameDir(instancesRoot: string, id: string, game: AgentGameId): string {
  return path.join(instanceDir(instancesRoot, id), ...gameSubdir(game));
}

const isPosixAbsolute = (p: string) => p.startsWith("/");
const isWinAbsoluteOrDrive = (p: string) => /^[A-Za-z]:/.test(p) || p.startsWith("\\\\");

/**
 * Lexical validation of an API path (relative to the game dir, "/"-separated). Returns the
 * normalised segments. Used both for files (`kind: "file"`) and directories (`kind: "dir"`).
 */
export function checkRelativePath(rel: unknown, game: AgentGameId, kind: "file" | "dir"): string[] {
  if (typeof rel !== "string") throw badRequest("path is required");
  if (rel.length > 256) throw badRequest("path too long");
  if (rel.includes("\0")) throw badRequest("path contains a NUL byte");
  if (rel.includes("\\")) throw badRequest("use / as the path separator");
  if (isPosixAbsolute(rel) || isWinAbsoluteOrDrive(rel) || path.isAbsolute(rel)) throw badRequest("absolute paths are not allowed");
  const segments = rel.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.some((s) => s === "..")) throw badRequest("'..' is not allowed in paths");
  if (segments.some((s) => s.includes(":"))) throw badRequest("':' is not allowed in paths");
  if (!isAllowedSegments(segments, game, kind)) throw new HttpError(403, `path is outside the allowed config area: ${rel}`);
  return segments;
}

function isAllowedSegments(segments: string[], game: AgentGameId, kind: "file" | "dir"): boolean {
  if (kind === "dir") {
    // "" (game dir root, listed through the allowlist) or anything under cfg/.
    return segments.length === 0 || segments[0] === "cfg";
  }
  const last = segments[segments.length - 1];
  if (!last || !TEXT_EXTENSIONS.has(path.extname(last).toLowerCase())) return false;
  if (segments.length === 1) return allowedRootFiles(game).includes(last);
  return segments[0] === "cfg";
}

function realpathOrNull(p: string): string | null {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

export interface ResolvedPath {
  /** Normalised API path, e.g. "cfg/server.cfg". */
  rel: string;
  /** Real absolute path to operate on (symlinks resolved, re-validated). */
  abs: string;
  exists: boolean;
}

/**
 * Resolves an API path to a real filesystem path inside the instance's game dir, re-checking the
 * allowlist after resolving symlinks (so `cfg/evil -> /etc` is rejected). For a file that doesn't
 * exist yet, its parent dir must exist and resolve inside the allowed area.
 */
export function resolveGamePath(root: string, game: AgentGameId, rel: unknown, kind: "file" | "dir"): ResolvedPath {
  const segments = checkRelativePath(rel, game, kind);
  const base = path.resolve(root);
  const target = path.resolve(base, ...segments);
  const relCheck = path.relative(base, target);
  if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) throw new HttpError(403, "path escapes the game dir");

  const realBase = realpathOrNull(base);
  if (!realBase) throw notFound("game files are not installed");

  let realTarget = realpathOrNull(target);
  const exists = realTarget !== null;
  if (!realTarget) {
    // A dangling symlink also has no real path, but writing to it would create its target, wherever that is.
    if (isSymlink(target)) throw new HttpError(403, "path is a broken symbolic link");
    const parentReal = realpathOrNull(path.dirname(target));
    if (!parentReal) throw notFound(`no such directory: ${segments.slice(0, -1).join("/") || "."}`);
    realTarget = path.join(parentReal, path.basename(target));
  }
  const realRel = path.relative(realBase, realTarget);
  if (realRel.startsWith("..") || path.isAbsolute(realRel)) throw new HttpError(403, "path resolves outside the game dir");
  const realSegments = realRel === "" ? [] : realRel.split(path.sep);
  if (!isAllowedSegments(realSegments, game, kind)) throw new HttpError(403, "path resolves outside the allowed config area");
  return { rel: segments.join("/"), abs: realTarget, exists };
}
