import { hasPermission, runsGames, type Permission, type WsEvent } from "@rcon/shared";

/** Settings that give control of a server or of its log stream. Nobody gets them back from the panel. */
const SERVER_SECRETS = "rcon_password|rconpassword|sv_logsecret|sv_setsteamaccount|admin\\.password|vars\\.adminPassword|net_serverRemoteConsolePassword|net_clientRemoteConsolePassword|master_rcon_password|pb_sv_httpkey|rcon\\.password|rcon\\.sslpwd|server\\.reportsserverendpointkey|admin\\.enableRemoteAdmin|mm_rcon\\.rconPassword|mm_rcon\\.rconBasicPassword";
/** Passwords players type to join: fine for the people running the games, not for viewers. */
const JOIN_PASSWORDS = "sv_password|g_password|tv_password|tv_relaypassword|vars\\.gamePassword|SetServerPassword|SetServerPasswordForSpectator|SetRefereePassword|spectator_password|vip_password|qtv_password|g_privatePassword|sv_privatePassword|sv\\.password|game\\.serverPassword|game\\.serverReservedPassword";

/** `name value`, `name "value"`, and the ways consoles print a setting: `"name" = "value"`, `"name" is:"value"`, `name: "value"`. */
const setting = (names: string) => new RegExp(String.raw`\b(${names})("?[ \t]*(?:=|:|is:?)[ \t]*|"?[ \t]+)("[^"\n]*"?|[^\s;"]+)`, "gi");
const SECRETS = setting(SERVER_SECRETS);
const SECRETS_AND_JOIN = setting(`${SERVER_SECRETS}|${JOIN_PASSWORDS}`);
/** TrackMania: the new admin password is the second value, and settings print as `Password: value`. */
const GBX_ADMIN = /\b(ChangeAuthPassword[ \t]+(?:"[^"\n]*"|[^\s"]+)[ \t]+)("(?:[^"\n]|"")*"?|\S+)/gi;
/** Battlefield 1942: `admin.enableRemoteConsole <user> <password> [port]`. */
const BF_ADMIN = /(\badmin\.enableRemoteConsole[ \t]+\S+[ \t]+)("[^"\n]*"?|[^\s;"]+)/gi;
/** PunkBuster: `pb_sv_uconadd <type> <address> <user> <password>`. */
const PB_ADMIN = /(\bpb_sv_uconadd[ \t]+\S+[ \t]+\S+[ \t]+\S+[ \t]+)("[^"\n]*"?|[^\s;\]]+)/gi;
const GBX_FIELDS = /^([ \t]*(?:Password|PasswordForSpectator|RefereePassword)[ \t]*:[ \t]*)\S.*$/gm;
/** The CS2 log address ends with the server's log secret. */
const LOG_URL = /(\/log\/\d+\/)\d+/g;

/** Blanks RCON passwords, log secrets and Steam server tokens in console text. */
export function redactSecrets(text: string): string {
  return text.replace(SECRETS, "$1$2***").replace(GBX_ADMIN, "$1***").replace(PB_ADMIN, "$1***").replace(BF_ADMIN, "$1***").replace(LOG_URL, "$1***");
}

/** A copy of a JSON value with every `password` blanked, including ones typed into command lines. The original (often live state) is untouched. */
export function redactPasswords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPasswords);
  if (typeof value === "string") return value.replace(SECRETS_AND_JOIN, "$1$2***").replace(GBX_ADMIN, "$1***").replace(PB_ADMIN, "$1***").replace(BF_ADMIN, "$1***").replace(GBX_FIELDS, "$1***").replace(LOG_URL, "$1***");
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "password" && typeof v === "string" ? "" : redactPasswords(v)]));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** What a live-feed event looks like to a user, or null when they must not receive it. */
export function forUser(event: WsEvent, user: { permissions: readonly Permission[] }): WsEvent | null {
  // Command output and raw log lines carry secrets and player IPs.
  if (event.type === "console" && !hasPermission(user, "console.use", "servers.control")) return null;
  if (event.type === "log" && !hasPermission(user, "console.use", "servers.control", "players.moderate")) return null;
  return event.type === "match" && !runsGames(user) ? (redactPasswords(event) as WsEvent) : event;
}
