import { describe, expect, it } from "vitest";
import { chatCommand, parseLogBody, parseUdpLogPacket, stripLogPrefix } from "../src/games/logs.js";
import { presetCommands, toSteamId64 } from "@rcon/shared";

const udp = (s: string) => Buffer.concat([Buffer.from([0xff, 0xff, 0xff, 0xff]), Buffer.from(s + "\n\0")]);

describe("log packets", () => {
  it("reads GoldSrc, Source and secret-prefixed packets", () => {
    expect(parseUdpLogPacket(udp('log L 12/21/2026 - 15:00:00: Loading map "de_dust2"'))).toEqual({ secret: null, body: 'Loading map "de_dust2"' });
    expect(parseUdpLogPacket(udp('RL 12/21/2026 - 15:00:00: World triggered "Round_Start"'))).toEqual({ secret: null, body: 'World triggered "Round_Start"' });
    expect(parseUdpLogPacket(udp('S424242L 12/21/2026 - 15:00:00: World triggered "Round_Start"'))?.secret).toBe("424242");
    expect(parseUdpLogPacket(Buffer.from("garbage"))).toBeNull();
  });

  it("strips CS2 HTTP prefixes", () => {
    expect(stripLogPrefix('12/21/2026 - 15:00:00.123 - "a<2><[U:1:1]><CT>" say "hi"')).toBe('"a<2><[U:1:1]><CT>" say "hi"');
    expect(stripLogPrefix('L 12/21/2026 - 15:00:00: World triggered "Round_Start"')).toBe('World triggered "Round_Start"');
  });
});

describe("log events", () => {
  it("parses chat", () => {
    expect(parseLogBody('"s1mple<2><[U:1:73936547]><CT>" say "!ready"')).toEqual({
      kind: "chat",
      player: { name: "s1mple", userId: 2, steamId: "[U:1:73936547]", team: "CT" },
      teamOnly: false,
      message: "!ready",
    });
    expect(parseLogBody('"f0rest<7><STEAM_0:1:123><TERRORIST>" say_team "eco" (dead)')).toMatchObject({ teamOnly: true, message: "eco" });
  });

  it("parses kills with and without positions", () => {
    expect(parseLogBody('"A<2><[U:1:1]><CT>" [100 -20 64] killed "B<3><[U:1:2]><TERRORIST>" [0 0 0] with "ak47" (headshot)')).toMatchObject({
      kind: "kill",
      killer: { name: "A", team: "CT" },
      victim: { name: "B", team: "TERRORIST" },
      weapon: "ak47",
      headshot: true,
    });
    expect(parseLogBody('"A<2><STEAM_0:0:1><CT>" killed "B<3><BOT><TERRORIST>" with "awp"')).toMatchObject({ weapon: "awp", headshot: false });
  });

  it("parses team changes in both formats", () => {
    expect(parseLogBody('"A<2><STEAM_0:0:1><Unassigned>" joined team "CT"')).toMatchObject({ kind: "team", team: "CT" });
    expect(parseLogBody('"A<2><[U:1:1]>" switched from team <Unassigned> to <TERRORIST>')).toMatchObject({ kind: "team", team: "TERRORIST" });
  });

  it("parses round ends, scores, game over and maps", () => {
    expect(parseLogBody('Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "3") (T "1")')).toEqual({ kind: "round-end", winner: "CT", reason: "SFUI_Notice_CTs_Win", ct: 3, t: 1 });
    expect(parseLogBody('Team "TERRORIST" triggered "Terrorists_Win" (CT "0") (T "1")')).toMatchObject({ winner: "TERRORIST", t: 1 });
    expect(parseLogBody('Team "TERRORIST" triggered "Target_Bombed"')).toMatchObject({ kind: "round-end", winner: "TERRORIST", ct: null });
    expect(parseLogBody('Team "CT" scored "7" with "5" players')).toEqual({ kind: "team-score", team: "CT", score: 7 });
    expect(parseLogBody("Game Over: competitive mg_active de_dust2 score 13:7 after 34 min")).toEqual({ kind: "game-over", map: "de_dust2", ct: 13, t: 7 });
    expect(parseLogBody('World triggered "Match_Start" on "de_mirage"')).toEqual({ kind: "match-start", map: "de_mirage" });
    expect(parseLogBody('Started map "de_nuke" (CRC "123")')).toEqual({ kind: "map", map: "de_nuke" });
    expect(parseLogBody('"A<2><BOT><CT>" disconnected (reason "Kicked by Console")')).toMatchObject({ kind: "disconnect", reason: "Kicked by Console" });
    expect(parseLogBody("server cvars start")).toBeNull();
  });

  it("detects chat commands", () => {
    expect(chatCommand("!ready")).toBe("ready");
    expect(chatCommand(".READY please")).toBe("ready");
    expect(chatCommand("ready")).toBeNull();
  });
});

describe("helpers", () => {
  it("converts SteamIDs", () => {
    expect(toSteamId64("STEAM_0:1:12345")).toBe("76561197960290419");
    expect(toSteamId64("[U:1:24691]")).toBe("76561197960290419");
    expect(toSteamId64("BOT")).toBeNull();
  });

  it("keeps // inside quotes when stripping preset comments", () => {
    expect(presetCommands(['// header', 'mp_maxrounds 24 // MR12', 'logaddress_add_http "http://x/y"', ""])).toEqual([
      "mp_maxrounds 24",
      'logaddress_add_http "http://x/y"',
    ]);
  });
});
