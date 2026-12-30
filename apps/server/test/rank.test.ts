import { describe, expect, it } from "vitest";
import type { ServerConfig } from "@rcon/shared";
import { openMemoryDb } from "../src/lib/db.js";
import { ChatRepo } from "../src/services/repos2.js";
import { LiveTracker } from "../src/services/live.js";
import { ALL_SERVERS, RankRepo, RankService, skillDelta } from "../src/services/rank.js";

const server: ServerConfig = { id: 1, name: "S", game: "cs2", host: "127.0.0.1", port: 27015, rconPort: null, rconUser: "", adminPlugin: "none", group: "", notes: "", hasPassword: true, createdAt: "" };

function setup() {
  const db = openMemoryDb();
  db.prepare("INSERT INTO servers (id, name, game, host, port) VALUES (1, 'S', 'cs2', '127.0.0.1', 27015), (2, 'S2', 'cs2', '127.0.0.1', 27016)").run();
  const live = new LiveTracker(new ChatRepo(db), () => undefined);
  const repo = new RankRepo(db);
  const said: string[] = [];
  new RankService({ repo, live, getServer: (id) => (id === 1 ? server : { ...server, id }), say: async (_s, t) => void said.push(t) });
  return { live, repo, said };
}

const A = '"ZywOo<2><[U:1:100]><CT>"';
const B = '"s1mple<3><[U:1:200]><TERRORIST>"';
const BOT = '"Bot<4><BOT><TERRORIST>"';

describe("rank statistics", () => {
  it("counts kills, deaths, headshots, assists, bomb plays, weapons and skill per server and overall", () => {
    const t = setup();
    t.live.ingest(1, 'World triggered "Round_Start"');
    t.live.ingest(1, `${A} [0 0 0] killed ${B} [0 0 0] with "ak47" (headshot)`);
    t.live.ingest(1, `${A} killed ${BOT} with "awp"`);
    t.live.ingest(1, `${B} assisted killing ${A}`);
    t.live.ingest(1, `${B} triggered "Planted_The_Bomb"`);
    t.live.ingest(1, 'Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "1") (T "0")');
    t.live.ingest(2, `${B} killed ${A} with "deagle"`);

    const a = t.repo.player("[U:1:100]", 1)!;
    expect(a).toMatchObject({ kills: 2, deaths: 0, headshots: 1, rounds: 1, roundsWon: 1, rank: 1 });
    expect(a.skill).toBeGreaterThan(1000);
    expect(a.weapons).toEqual(expect.arrayContaining([{ weapon: "ak47", kills: 1, headshots: 1 }, { weapon: "awp", kills: 1, headshots: 0 }]));
    const b = t.repo.player("[U:1:200]", 1)!;
    expect(b).toMatchObject({ kills: 0, deaths: 1, assists: 1, plants: 1, rounds: 1, roundsWon: 0 });

    const overall = t.repo.player("[U:1:100]", ALL_SERVERS)!;
    expect(overall).toMatchObject({ kills: 2, deaths: 1 });
    expect(t.repo.player("BOT", 1)).toBeNull();
    expect(t.repo.summary(1)).toMatchObject({ players: 2, kills: 2, headshots: 1 });
    expect(t.repo.list({ serverId: 1, limit: 10, offset: 0 }).rows.map((r) => r.name)).toEqual(["ZywOo", "s1mple"]);
  });

  it("punishes team kills and ignores suicides for kills", () => {
    const t = setup();
    t.live.ingest(1, `${A} killed "apEX<5><[U:1:300]><CT>" with "m4a1"`);
    t.live.ingest(1, `${A} killed ${A} with "world"`);
    const a = t.repo.player("[U:1:100]", 1)!;
    expect(a).toMatchObject({ kills: 0, deaths: 1 });
    expect(a.skill).toBe(995);
  });

  it("rewards beating stronger players more", () => {
    expect(skillDelta(1000, 1200)).toBeGreaterThan(skillDelta(1200, 1000));
    expect(skillDelta(1000, 1000)).toBeCloseTo(4);
  });

  it("answers !rank, /rank and !top in chat, with a cooldown and an off switch", async () => {
    const t = setup();
    t.live.ingest(1, `${A} killed ${B} with "ak47" (headshot)`);
    t.live.ingest(1, `${A} say "!rank"`);
    t.live.ingest(1, `${A} say "/rank"`); // cooldown
    t.live.ingest(1, `${B} say "!top"`);
    await new Promise((r) => setTimeout(r, 10));
    expect(t.said).toHaveLength(2);
    expect(t.said[0]).toMatch(/^\[RANK\] ZywOo: #1 of 2 \| skill \d+ \| K\/D 1\.00 \| HS 100%$/);
    expect(t.said[1]).toMatch(/^\[RANK\] Top: #1 ZywOo/);
    t.repo.setChatEnabled(1, false);
    t.live.ingest(1, `"apEX<5><[U:1:300]><CT>" say "!rank"`);
    await new Promise((r) => setTimeout(r, 10));
    expect(t.said).toHaveLength(2);
  });

  it("resets per server or everywhere", () => {
    const t = setup();
    t.live.ingest(1, `${A} killed ${B} with "ak47"`);
    t.repo.reset(1);
    expect(t.repo.player("[U:1:100]", 1)).toBeNull();
    expect(t.repo.player("[U:1:100]", ALL_SERVERS)).not.toBeNull();
    t.repo.reset(null);
    expect(t.repo.player("[U:1:100]", ALL_SERVERS)).toBeNull();
  });
});
