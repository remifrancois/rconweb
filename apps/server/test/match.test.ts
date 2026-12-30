import { describe, expect, it, beforeEach } from "vitest";
import type { ServerConfig, WsEvent } from "@rcon/shared";
import { openMemoryDb } from "../src/lib/db.js";
import { ChatRepo, MatchRepo, PresetRepo } from "../src/services/repos2.js";
import { LiveTracker } from "../src/services/live.js";
import { MatchManager } from "../src/services/match.js";

const server = (game: ServerConfig["game"]): ServerConfig => ({
  id: 1,
  name: "Test",
  game,
  host: "127.0.0.1",
  port: 27015,
  rconPort: null,
  rconUser: "",
  adminPlugin: "none",
  group: "",
  notes: "",
  hasPassword: true,
  createdAt: "",
});

function setup(game: ServerConfig["game"]) {
  const db = openMemoryDb();
  db.prepare("INSERT INTO servers (id, name, game, host, port) VALUES (1, 'Test', ?, '127.0.0.1', 27015)").run(game);
  const sent: string[] = [];
  const events: WsEvent[] = [];
  const live = new LiveTracker(new ChatRepo(db), (e) => events.push(e));
  const s = server(game);
  const ok = (command: string) => ({ serverId: 1, ok: true, command, output: "", durationMs: 0 });
  const mgr = new MatchManager({
    getServer: () => s,
    exec: async (_s, cmds) => {
      sent.push(...cmds);
      return cmds.map(ok);
    },
    script: async (_s, lines) => {
      sent.push(...lines);
      return lines.map(ok);
    },
    currentMap: async () => "de_dust2",
    live,
    repo: new MatchRepo(db),
    presets: new PresetRepo(db),
    emit: (e) => events.push(e),
    sleep: async () => undefined,
  });
  const idle = () => new Promise((r) => setTimeout(r, 5));
  const say = (name: string, uid: number, team: string, msg: string) => live.ingest(1, `"${name}<${uid}><[U:1:${uid}]><${team}>" say "${msg}"`);
  return { mgr, live, sent, events, idle, say, s };
}

describe("MatchManager on CS2", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup("cs2");
  });

  it("runs warmup → ready → knife → switch → live → score → game over", async () => {
    const m = await t.mgr.start(t.s, { presetId: "1v1", map: null, team1: "Vitality", team2: "NaVi", readyNeeded: 2, knife: true });
    expect(m.phase).toBe("warmup");
    expect(t.sent).toContain('mp_teamname_1 "Vitality"');
    expect(t.sent).toContain("mp_warmup_start");

    t.say("ZywOo", 2, "CT", "!ready");
    t.say("s1mple", 3, "TERRORIST", ".ready");
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("knife");
    expect(t.sent).toContain("mp_give_player_c4 0");

    // T side (NaVi) wins the knife and switches
    t.live.ingest(1, 'Team "TERRORIST" triggered "Terrorists_Win" (CT "0") (T "1")');
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("knife-choice");
    t.say("ZywOo", 2, "CT", "!switch"); // loser can't choose
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("knife-choice");
    t.say("s1mple", 3, "TERRORIST", "!switch");
    await t.idle();
    const live = t.mgr.get(1)!;
    expect(live.phase).toBe("live");
    expect(live.team1Side).toBe("TERRORIST");
    expect(t.sent).toContain("mp_swapteams");

    // after the swap the players' teams change in the logs
    t.live.ingest(1, '"ZywOo<2><[U:1:2]>" switched from team <CT> to <TERRORIST>');
    t.live.ingest(1, '"s1mple<3><[U:1:3]>" switched from team <TERRORIST> to <CT>');
    t.live.ingest(1, 'Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "1") (T "0")');
    await t.idle();
    expect(t.mgr.get(1)).toMatchObject({ score1: 0, score2: 1 });

    t.say("s1mple", 3, "CT", "!tech");
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("paused");
    t.say("s1mple", 3, "CT", "!unpause");
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("paused");
    t.say("ZywOo", 2, "TERRORIST", "!unpause");
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("live");
    expect(t.sent).toContain("mp_unpause_match");

    t.live.ingest(1, "Game Over: competitive mg_active de_dust2 score 16:9 after 20 min");
    await t.idle();
    expect(t.mgr.get(1)).toMatchObject({ phase: "ended", score1: 9, score2: 16 });
  });

  it("refuses a second match on the same server", async () => {
    await t.mgr.start(t.s, { presetId: "5v5", map: null, team1: "A", team2: "B", readyNeeded: 10, knife: false });
    await expect(t.mgr.start(t.s, { presetId: "5v5", map: null, team1: "A", team2: "B", readyNeeded: 10, knife: false })).rejects.toThrow(/already running/);
  });

  it("lets the admin force the start and end", async () => {
    await t.mgr.start(t.s, { presetId: "5v5", map: null, team1: "A", team2: "B", readyNeeded: 10, knife: false });
    await t.mgr.control(1, "force-start");
    expect(t.mgr.get(1)!.phase).toBe("live");
    await t.mgr.control(1, "end");
    expect(t.mgr.get(1)!.phase).toBe("ended");
  });
});

describe("MatchManager on CSS (LO3, manual halftime)", () => {
  it("counts rounds, stops at halftime, goes live again and detects the winner", async () => {
    const t = setup("css");
    // 1v1 preset: mp_maxrounds 30 -> halftime at 15, win at 16
    await t.mgr.start(t.s, { presetId: "1v1", map: null, team1: "A", team2: "B", readyNeeded: 2, knife: true });
    expect(t.mgr.get(1)!.settings.knife).toBe(false); // knife is CS2 only
    t.say("a", 2, "CT", "!ready");
    t.say("b", 3, "TERRORIST", "!ready");
    await t.idle();
    expect(t.mgr.get(1)!.phase).toBe("live");
    expect(t.sent.filter((c) => c === "mp_restartgame 1")).toHaveLength(3);

    for (let i = 0; i < 15; i++) t.live.ingest(1, `Team "${i < 10 ? "CT" : "TERRORIST"}" triggered "CTs_Win" (CT "0") (T "0")`.replace(/ \(CT.*$/, ""));
    await t.idle();
    expect(t.mgr.get(1)).toMatchObject({ phase: "halftime", score1: 10, score2: 5 });

    // players switch sides, then ready again
    t.live.ingest(1, '"a<2><[U:1:2]><CT>" joined team "TERRORIST"');
    t.live.ingest(1, '"b<3><[U:1:3]><TERRORIST>" joined team "CT"');
    t.say("a", 2, "TERRORIST", "!ready");
    t.say("b", 3, "CT", "!ready");
    await t.idle();
    expect(t.mgr.get(1)).toMatchObject({ phase: "live", half: 2 });

    for (let i = 0; i < 6; i++) t.live.ingest(1, 'Team "TERRORIST" triggered "Terrorists_Win"');
    await t.idle();
    expect(t.mgr.get(1)).toMatchObject({ phase: "ended", score1: 16, score2: 5 });
  });
});
