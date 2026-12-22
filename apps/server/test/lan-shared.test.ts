import { describe, expect, it } from "vitest";
import {
  checkRoster,
  describeSeats,
  eventSlug,
  generateTournament,
  parseMarkdown,
  parseRegistrationCsv,
  parseSeat,
  reportSeries,
  seatLabel,
  validateSeating,
  type TournamentRecord,
  type TournamentTeam,
} from "@rcon/shared";
import { podium } from "../src/services/lan/podium.js";
import { crc32, zipStored } from "../src/lib/zip.js";

describe("markdown subset", () => {
  it("renders headings, lists, bold and https links", () => {
    const b = parseMarkdown("# Rules\n\nNo **cheating** here.\nSecond line.\n\n- one\n- two\n\n1. a\n2. [site](https://example.com/x)");
    expect(b[0]).toMatchObject({ t: "heading", level: 1 });
    expect(b[1]).toMatchObject({ t: "p" });
    expect(JSON.stringify(b[1])).toContain('"t":"bold"');
    expect(b[2]).toMatchObject({ t: "ul" });
    expect(b[3]).toMatchObject({ t: "ol" });
    expect(JSON.stringify(b[3])).toContain('"href":"https://example.com/x"');
  });

  it("keeps raw HTML as text and drops dangerous link targets", () => {
    const b = parseMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)>\n\n[click](javascript:alert(1)) [d](data:text/html,<b>) [ok](mailto:a@b.co)');
    const [p1, p2] = b as [{ t: "p"; c: { t: string; v?: string; href?: string }[] }, { t: "p"; c: { t: string; v?: string; href?: string }[] }];
    expect(p1.c.every((n) => n.t === "text")).toBe(true);
    expect(p1.c.map((n) => n.v).join("")).toContain("<script>");
    const links = p2.c.filter((n) => n.t === "link");
    expect(links.map((l) => l.href)).toEqual(["mailto:a@b.co"]);
    expect(p2.c.map((n) => n.v).join("")).toContain("javascript:alert(1)"); // shown as plain text, not a link
  });
});

describe("seats", () => {
  const grid = { rows: 3, cols: 4 };
  it("parses and labels seats", () => {
    expect(parseSeat("c4")).toEqual({ row: 2, col: 3 });
    expect(parseSeat("C0")).toBeNull();
    expect(parseSeat("4C")).toBeNull();
    expect(seatLabel(0, 0)).toBe("A1");
  });
  it("validates a batch as a whole, so swaps work", () => {
    const players = [
      { id: 1, seat: "A1" },
      { id: 2, seat: "A2" },
      { id: 3, seat: "" },
    ];
    expect(validateSeating(grid, players, [{ playerId: 1, seat: "A2" }, { playerId: 2, seat: "A1" }])).toEqual([]);
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "A1" }])).toEqual([{ playerId: 3, code: "taken", seat: "A1" }]);
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "D1" }])[0]!.code).toBe("outside_grid");
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "A5" }])[0]!.code).toBe("outside_grid");
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "zz" }])[0]!.code).toBe("bad_seat");
    expect(validateSeating(grid, players, [{ playerId: 9, seat: "B1" }])[0]!.code).toBe("unknown_player");
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "B1" }, { playerId: 2, seat: "B1" }]).map((e) => e.code)).toEqual(["taken"]);
    expect(validateSeating(grid, players, [{ playerId: 3, seat: "" }, { playerId: 3, seat: "B2" }])[0]!.code).toBe("duplicate");
  });
  it("describes seat groups compactly", () => {
    expect(describeSeats(["C2", "C1", "C3", "D1", "D3"])).toBe("C1-C3, D1, D3");
  });
});

describe("roster checks and CSV", () => {
  const p = (name: string, steamId: string) => ({ name, steamId });
  it("flags size, invalid and duplicated SteamIDs in any format", () => {
    const team = { team: "A", players: [p("a", "STEAM_0:1:100"), p("b", "76561197960265929"), p("c", "nope"), p("d", "")] };
    const codes = checkRoster(team, { min: 5, max: 5 }).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["too_few", "duplicate_in_team", "invalid_steamid", "missing_steamid"]));
    // 76561197960265929 = STEAM_0:1:100 = [U:1:201]
    const other = { team: "B", players: [p("x", "[U:1:201]")] };
    expect(checkRoster(other, { min: 1, max: 5 }, [team]).map((i) => i.code)).toContain("duplicate_across");
    expect(checkRoster(other, { min: 1, max: 5 }, [], ["STEAM_0:1:100"]).map((i) => i.code)).toContain("already_in_event");
    expect(checkRoster({ team: "b", players: [p("x", "STEAM_0:0:5")] }, { min: 1, max: 5 }, [other]).map((i) => i.code)).toContain("duplicate_team");
    expect(checkRoster({ team: "C", players: [p("x", "STEAM_0:0:5")] }, { min: 1, max: 2 })).toEqual([]);
    expect(checkRoster({ team: "C", players: [p("x", "STEAM_0:0:5"), p("y", "STEAM_0:0:6"), p("z", "STEAM_0:0:7")] }, { min: 1, max: 2 })[0]!.code).toBe("too_many");
  });
  it("groups CSV lines by team", () => {
    const d = parseRegistrationCsv("team,player,steamid,tag,contact\nAlpha,a1,STEAM_0:0:1,ALP,a@x.co\nBeta,b1,STEAM_0:0:2\nalpha,a2,STEAM_0:0:3\n\n");
    expect(d.map((x) => [x.team, x.tag, x.players.length])).toEqual([["Alpha", "ALP", 2], ["Beta", "", 1]]);
    expect(d[0]!.contact).toBe("a@x.co");
  });
});

describe("podium", () => {
  const teams: TournamentTeam[] = ["Alpha", "Bravo", "Charlie", "Delta"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [] }));
  const record = (format: "single-elim" | "round-robin", thirdPlace = false): TournamentRecord => {
    const options = { bestOf: 1 as const, mapPool: ["de_a"], thirdPlace };
    return {
      id: 1, name: "Cup", game: "cs2", status: "running", format, teams, options, lanEventId: 1, createdAt: "", updatedAt: "",
      settings: { presetId: "5v5", knife: false, serverIds: [], password: "", record: true, autoAdvance: false, playersPerTeam: 5 },
      data: generateTournament({ format, teams, options }),
    };
  };
  const win = (t: TournamentRecord, id: string, w: string) => {
    const m = t.data!.matches.find((x) => x.id === id)!;
    const first = m.slots[0].teamId === w;
    t.data = reportSeries(t.data!, id, [{ map: "de_a", score1: first ? 13 : 5, score2: first ? 5 : 13, winnerId: w }]);
  };
  it("is empty until the final is played", () => {
    expect(podium(record("single-elim"))).toEqual([]);
  });
  it("gives champion, finalist and third-place winner", () => {
    const t = record("single-elim", true);
    const [a, b] = [t.data!.matches.find((m) => m.id === "W1-1")!, t.data!.matches.find((m) => m.id === "W1-2")!];
    win(t, "W1-1", a.slots[0].teamId!);
    win(t, "W1-2", b.slots[0].teamId!);
    const final = t.data!.matches.find((m) => m.id === "W2-1")!;
    win(t, "W2-1", final.slots[0].teamId!);
    const third = t.data!.matches.find((m) => m.bracket === "third-place")!;
    win(t, third.id, third.slots[1].teamId!);
    const p = podium(t);
    expect(p.map((x) => x.place)).toEqual([1, 2, 3]);
    expect(p[0]!.team).not.toBe(p[1]!.team);
    expect(new Set(p.map((x) => x.team)).size).toBe(3);
  });
});

describe("misc", () => {
  it("makes safe unique slugs", () => {
    expect(eventSlug("Été LAN #2 !!", 7)).toBe("ete-lan-2-7");
    expect(eventSlug("../../etc", 3)).toBe("etc-3");
    expect(eventSlug("日本", 4)).toBe("event-4");
  });
  it("writes a readable stored zip", () => {
    const z = zipStored([{ name: "a/x.txt", data: Buffer.from("hello") }], new Date("2026-01-01T00:00:00Z"));
    expect(z.subarray(0, 4).toString("hex")).toBe("504b0304");
    expect(z.readUInt32LE(14)).toBe(crc32(Buffer.from("hello")));
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
});
