import { describe, expect, it } from "vitest";
import { ADMIN_PLUGIN_CATEGORIES, QUICK_ACTIONS, actionAvailable, supportedPlayerActions } from "@rcon/shared";
import { renderPlayerAction, renderQuickAction, TemplateError } from "../src/services/templates.js";

const amx = (id: string, p: Record<string, unknown> = {}) => renderQuickAction(id, "cs16", p, "amxmodx");
const sm = (id: string, p: Record<string, unknown> = {}) => renderQuickAction(id, "css", p, "sourcemod");

describe("AMX Mod X commands (CS 1.6)", () => {
  it("renders admin, chat and vote commands", () => {
    expect(amx("amx-who")).toEqual(["amx_who"]);
    expect(amx("amx-pause")).toEqual(["amx_pause"]);
    expect(amx("amx-addban", { target: "STEAM_0:1:12345", minutes: 60, reason: "cheat" })).toEqual(['amx_addban "STEAM_0:1:12345" 60 "cheat"']);
    expect(amx("amx-unban", { target: "203.0.113.7" })).toEqual(['amx_unban "203.0.113.7"']);
    expect(amx("amx-leave", { tags: "[LAN] [ORG]" })).toEqual(["amx_leave [LAN] [ORG]"]);
    expect(amx("amx-cvar", { cvar: "mp_timelimit" })).toEqual(["amx_cvar mp_timelimit"]);
    expect(amx("amx-cvar", { cvar: "mp_timelimit", value: "30" })).toEqual(['amx_cvar mp_timelimit "30"']);
    expect(amx("amx-cfg", { file: "server.cfg" })).toEqual(["amx_cfg server.cfg"]);
    expect(amx("amx-pausecfg", { op: "save" })).toEqual(["amx_pausecfg save"]);
    expect(amx("amx-amxx", { what: "cmds" })).toEqual(["amxx cmds"]);
    expect(amx("amx-say", { message: "gl hf" })).toEqual(['amx_say "gl hf"']);
    expect(amx("amx-chat", { message: "admins only" })).toEqual(['amx_chat "admins only"']);
    expect(amx("amx-tsay", { color: "red", message: "hi" })).toEqual(['amx_tsay red "hi"']);
    expect(amx("amx-csay", { message: "hi" })).toEqual(['amx_csay green "hi"']);
    expect(amx("amx-votemap", { maps: "de_dust2, de_nuke  de_train" })).toEqual(["amx_votemap de_dust2 de_nuke de_train"]);
    expect(amx("amx-vote", { question: "OT?" })).toEqual(['amx_vote "OT?" "Yes" "No"']);
    expect(amx("amx-cancelvote")).toEqual(["amx_cancelvote"]);
  });

  it("is only offered on CS 1.6 servers running AMX Mod X", () => {
    const a = QUICK_ACTIONS.find((x) => x.id === "amx-who")!;
    expect(actionAvailable(a, "cs16", "amxmodx")).toBe(true);
    expect(actionAvailable(a, "cs16", "none")).toBe(false);
    expect(actionAvailable(a, "css", "sourcemod")).toBe(false);
    expect(() => renderQuickAction("amx-who", "cs16", {}, "none")).toThrow(TemplateError);
  });

  it("player actions", () => {
    const base = { userId: 7, name: "f0rest" };
    expect(renderPlayerAction("cs16", "amxmodx", { ...base, action: "slay" })).toEqual(["amx_slay #7"]);
    expect(renderPlayerAction("cs16", "amxmodx", { ...base, action: "slap", damage: 5 })).toEqual(["amx_slap #7 5"]);
    expect(renderPlayerAction("cs16", "amxmodx", { ...base, action: "psay", message: 'hi"; quit' })).toEqual(["amx_psay #7 \"hi', quit\""]);
    expect(renderPlayerAction("cs16", "amxmodx", { ...base, action: "votekick" })).toEqual(["amx_votekick #7"]);
    expect(supportedPlayerActions("cs16", "amxmodx")).toEqual(expect.arrayContaining(["slay", "slap", "psay", "votekick", "voteban"]));
    expect(supportedPlayerActions("cs16", "amxmodx")).not.toContain("burn");
  });
});

describe("SourceMod commands (CS:S / CS2)", () => {
  it("renders admin, target, chat and vote commands", () => {
    expect(sm("sm-who")).toEqual(["sm_who"]);
    expect(sm("sm-help")).toEqual(["sm_help"]);
    expect(sm("sm-help", { search: "ban" })).toEqual(["sm_help ban"]);
    expect(sm("sm-map", { map: "de_dust2" })).toEqual(["sm_map de_dust2"]);
    expect(sm("sm-execcfg", { file: "sourcemod/sm_warmode_on.cfg" })).toEqual(["sm_execcfg sourcemod/sm_warmode_on.cfg"]);
    expect(sm("sm-cvar", { cvar: "mp_friendlyfire", value: "1" })).toEqual(['sm_cvar mp_friendlyfire "1"']);
    expect(sm("sm-resetcvar", { cvar: "sv_gravity" })).toEqual(["sm_resetcvar sv_gravity"]);
    expect(sm("sm-addban", { minutes: 0, target: "STEAM_1:1:42", reason: "x" })).toEqual(['sm_addban 0 "STEAM_1:1:42" "x"']);
    expect(sm("sm-banip", { target: "198.51.100.2", minutes: 30 })).toEqual(['sm_banip "198.51.100.2" 30 "Banned by admin"']);
    expect(sm("sm-unban", { target: "[U:1:42]" })).toEqual(['sm_unban "[U:1:42]"']);
    expect(sm("sm-group", { target: "@t", op: "beacon" })).toEqual(["sm_beacon @t"]);
    expect(sm("sm-group", { target: "@all", op: "silence" })).toEqual(["sm_silence @all"]);
    expect(sm("sm-group-slap", { target: "@ct", damage: 10 })).toEqual(["sm_slap @ct 10"]);
    expect(sm("sm-play", { target: "@all", file: "ambient/misc/brass_bell_c.wav" })).toEqual(["sm_play @all ambient/misc/brass_bell_c.wav"]);
    for (const [id, cmd] of [["sm-say", "sm_say"], ["sm-chat", "sm_chat"], ["sm-csay", "sm_csay"], ["sm-hsay", "sm_hsay"], ["sm-msay", "sm_msay"]] as const) {
      expect(sm(id, { message: "hi" })).toEqual([`${cmd} "hi"`]);
    }
    expect(sm("sm-tsay", { color: "orange", message: "hi" })).toEqual(['sm_tsay orange "hi"']);
    expect(sm("sm-vote", { question: "OT?" })).toEqual(['sm_vote "OT?" "Yes" "No"']);
    expect(sm("sm-vote", { question: "Map?", a1: "a", a2: "b", a3: "c" })).toEqual(['sm_vote "Map?" "a" "b" "c"']);
    expect(sm("sm-votemap", { maps: "de_dust2 de_inferno" })).toEqual(["sm_votemap de_dust2 de_inferno"]);
    expect(sm("sm-votegravity", { values: "800 400" })).toEqual(["sm_votegravity 800 400"]);
    expect(renderQuickAction("sm-voteff", "cs2", {}, "sourcemod")).toEqual(["sm_voteff"]);
    expect(sm("sm-cancelvote")).toEqual(["sm_cancelvote"]);
  });

  it("rejects unsafe or malformed values", () => {
    expect(() => sm("sm-group", { target: "@me", op: "slay" })).toThrow(TemplateError);
    expect(() => sm("sm-group", { target: "@all", op: "rcon" })).toThrow(TemplateError);
    expect(() => sm("sm-play", { target: "@all", file: "../../cfg/server.cfg" })).toThrow(TemplateError);
    expect(() => sm("sm-play", { target: "@all", file: "a.wav; quit" })).toThrow(TemplateError);
    expect(() => sm("sm-unban", { target: "bob; quit" })).toThrow(/SteamID or an IPv4/);
    expect(() => sm("sm-votemap", { maps: "de_dust2;quit" })).toThrow(TemplateError);
    expect(() => sm("sm-votemap", { maps: "" })).toThrow(TemplateError);
    expect(() => sm("sm-votegravity", { values: "800 abc" })).toThrow(TemplateError);
    expect(() => sm("sm-cvar", { cvar: "sv_cheats;quit", value: "1" })).toThrow(TemplateError);
    expect(sm("sm-cvar", { cvar: "hostname", value: 'x"; quit' })).toEqual(["sm_cvar hostname \"x', quit\""]);
  });

  it("player actions", () => {
    const base = { userId: 3, name: "kennyS" };
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "burn", seconds: 5 })).toEqual(["sm_burn #3 5"]);
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "burn" })).toEqual(["sm_burn #3 10"]);
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "beacon" })).toEqual(["sm_beacon #3"]);
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "rename", newName: "Kenny" })).toEqual(['sm_rename #3 "Kenny"']);
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "silence" })).toEqual(["sm_silence #3"]);
    expect(renderPlayerAction("css", "sourcemod", { ...base, action: "voteban", reason: "afk" })).toEqual(['sm_voteban #3 "afk"']);
    expect(renderPlayerAction("cs2", "sourcemod", { ...base, action: "voteslay" })).toEqual(["sm_voteslay #3"]);
    expect(() => renderPlayerAction("css", "sourcemod", { ...base, action: "slap", damage: 500 })).toThrow(/Damage/);
    expect(() => renderPlayerAction("css", "sourcemod", { ...base, action: "psay" })).toThrow(/message/);
    expect(() => renderPlayerAction("css", "sourcemod", { ...base, action: "rename", newName: " " })).toThrow(/new name/);
    expect(() => renderPlayerAction("css", "none", { ...base, action: "slay" })).toThrow(TemplateError);
  });

  it("keeps the admin-plugin categories for AMX and SourceMod only", () => {
    const onTab = QUICK_ACTIONS.filter((a) => ADMIN_PLUGIN_CATEGORIES.includes(a.category));
    expect(onTab.length).toBe(40);
    expect(onTab.every((a) => a.plugins?.length === 1 && ["amxmodx", "sourcemod"].includes(a.plugins[0]!))).toBe(true);
    expect(new Set(QUICK_ACTIONS.map((a) => a.id)).size).toBe(QUICK_ACTIONS.length);
  });
});
