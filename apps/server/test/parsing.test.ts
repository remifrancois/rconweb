import { describe, expect, it } from "vitest";
import { parseMaps, parseStatus } from "../src/games/status.js";
import { renderPlayerAction, renderQuickAction, sanitizeText } from "../src/services/templates.js";

const CS2_STATUS = `Server:  Running [0.0.0.0:27015]
Client:  Disconnected
@ Current  :  game
source   : console
hostname : My CS2 LAN
spawn    : 1
version  : 1.40.1.2/14012 10096 secure  public
steamid  : [A:1:123:456] (90000000000000000)
udp/ip   : 0.0.0.0:27015 (public ip: 1.2.3.4)
os/type  : Linux dedicated
players  : 1 humans, 1 bots (10 max) (not hibernating) (unreserved)
loaded spawngroup(  1)  : SV:  [1: de_ancient | main lump | mapload]

---------players--------
  id     time ping loss      state   rate adr name
65535 [NoChan]    0    0 challenging      0unknown ''
    1      BOT    0    0     active      0 'Rezan'
    2    01:23   35    0     active 786432 192.168.1.10:27005 'Player One'
#end
`;

const CSS_STATUS = `hostname: Counter-Strike: Source LAN
version : 9540945/24 9540945 secure
udp/ip  : 10.0.0.1:27015  (public ip: 1.2.3.4)
map     : de_dust2 at: 0 x, 0 y, 0 z
players : 2 humans, 1 bots (24 max)
# userid name                uniqueid            connected ping loss state  adr
#      2 "Gamer \\"Q\\""        [U:1:12345]         05:12       45    0 active 192.168.1.20:27005
#      3 "Bot Kurt"           BOT                                 active
#      4 "Local"              STEAM_ID_LAN        00:10       5     0 active loopback
#end
`;

const CS16_STATUS = `hostname:  CS 1.6 Old School
version :  48/1.1.2.7/Stdio 8684 secure  (10)
tcp/ip  :  1.2.3.4:27015
map     :  de_inferno at: 0 x, 0 y, 0 z
players :  2 active (32 max)

#      name userid uniqueid frag time ping loss adr
# 1 "f0rest" 7 STEAM_0:1:12345   14 12:34  50    0 192.168.1.30:27005
# 2 "[POD]Bot" 8 BOT   3 00:30   0    0
2 users
`;

describe("parseStatus", () => {
  it("parses CS2", () => {
    const s = parseStatus(CS2_STATUS);
    expect(s.hostname).toBe("My CS2 LAN");
    expect(s.map).toBe("de_ancient");
    expect(s.players).toEqual([
      expect.objectContaining({ userId: 1, name: "Rezan", bot: true, ip: null }),
      expect.objectContaining({ userId: 2, name: "Player One", bot: false, ip: "192.168.1.10", ping: 35, time: "01:23", state: "active" }),
    ]);
  });

  it("parses CS:Source", () => {
    const s = parseStatus(CSS_STATUS);
    expect(s.map).toBe("de_dust2");
    expect(s.players).toHaveLength(3);
    expect(s.players[0]).toMatchObject({ userId: 2, steamId: "[U:1:12345]", ping: 45, time: "05:12", ip: "192.168.1.20", bot: false });
    expect(s.players[1]).toMatchObject({ userId: 3, name: "Bot Kurt", bot: true });
    expect(s.players[2]).toMatchObject({ userId: 4, ip: "loopback" });
  });

  it("parses CS 1.6", () => {
    const s = parseStatus(CS16_STATUS);
    expect(s.map).toBe("de_inferno");
    expect(s.players[0]).toMatchObject({ userId: 7, name: "f0rest", steamId: "STEAM_0:1:12345", score: 14, time: "12:34", ping: 50, ip: "192.168.1.30" });
    expect(s.players[1]).toMatchObject({ userId: 8, bot: true, ip: null });
  });

  it("extracts maps", () => {
    const out = "Dir: maps/*.bsp\nPENDING:   (fs) de_dust2.bsp\nPENDING:   (fs) cs_office.bsp\nde_mirage\nmp_timelimit\n";
    expect(parseMaps(out)).toEqual(["cs_office", "de_dust2", "de_mirage"]);
  });
});

describe("command templates", () => {
  it("renders quick actions per game", () => {
    expect(renderQuickAction("restart", "cs16", { seconds: 3 })).toEqual(["sv_restart 3"]);
    expect(renderQuickAction("restart", "cs2", {})).toEqual(["mp_restartgame 1"]);
    expect(renderQuickAction("bot-add", "cs2", { count: 3, team: "_ct" })).toEqual(["bot_add_ct", "bot_add_ct", "bot_add_ct"]);
    expect(renderQuickAction("game-mode", "cs2", { mode: "wingman" })).toEqual(["game_alias wingman"]);
  });

  it("blocks command injection through parameters", () => {
    expect(() => renderQuickAction("changelevel", "cs2", { map: "de_dust2; quit" })).toThrow();
    expect(() => renderQuickAction("changelevel", "cs2", { map: "../../etc" })).toThrow();
    expect(() => renderQuickAction("workshop-map", "cs2", { id: "123;quit" })).toThrow();
    expect(() => renderQuickAction("bot-add", "cs2", { count: 3, team: "; quit" })).toThrow();
    expect(() => renderQuickAction("bot-add", "cs2", { count: 500 })).toThrow();
    expect(renderQuickAction("say", "css", { message: 'gg"; quit' })).toEqual(["say \"gg', quit\""]);
  });

  it("offers plugin command sets only with the matching plugin", () => {
    expect(renderQuickAction("sm-reload", "css", { plugin: "basecommands" }, "sourcemod")).toEqual(["sm plugins reload basecommands"]);
    expect(() => renderQuickAction("sm-reload", "css", { plugin: "basecommands" }, "none")).toThrow(/not available/);
    expect(() => renderQuickAction("css-plugin-restart", "cs2", { plugin: "x; quit" }, "cssharp")).toThrow();
    expect(renderQuickAction("meta-list", "cs16", {}, "amxmodx")).toEqual(["meta list"]);
  });

  it("refuses actions a game doesn't support", () => {
    expect(() => renderQuickAction("workshop-map", "cs16", { id: "1" })).toThrow(/not available/);
  });

  it("renders moderation per plugin", () => {
    expect(renderPlayerAction("cs16", "none", { action: "kick", userId: 7 })).toEqual(['kick #7 "Removed by admin"']);
    expect(renderPlayerAction("css", "sourcemod", { action: "ban", userId: 2, minutes: 60, reason: "wallhack" })).toEqual(['sm_ban #2 60 "wallhack"']);
    expect(renderPlayerAction("cs2", "cssharp", { action: "mute", userId: 2, minutes: 10 })).toEqual(['css_mute #2 10 "Removed by admin"']);
    expect(renderPlayerAction("css", "none", { action: "banip", ip: "10.0.0.5", minutes: 0 })).toEqual(["addip 0 10.0.0.5", "writeip"]);
    expect(() => renderPlayerAction("cs2", "none", { action: "mute", userId: 2 })).toThrow(/not supported/);
    expect(() => renderPlayerAction("css", "none", { action: "banip", ip: "1.2.3.4; quit" })).toThrow();
  });

  it("sanitizes free text", () => {
    expect(sanitizeText('a"b;c\nd')).toBe("a'b,c d");
  });
});
