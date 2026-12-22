import { describe, expect, it } from "vitest";
import { buildGrid, moveAssignments, planTeamFill, teamShade, teamTag, type SeatPlayer } from "./seat-utils";

const p = (id: number, team: string, seat = ""): SeatPlayer => ({ id, name: `p${id}`, team, seat });
const grid = { rows: 2, cols: 4 };

describe("seat helpers", () => {
  it("builds the grid with players on their seats", () => {
    const cells = buildGrid(grid, [p(1, "A", "a2"), p(2, "B", "B4"), p(3, "A")]);
    expect(cells).toHaveLength(2);
    expect(cells[0]).toHaveLength(4);
    expect(cells[0]![1]).toMatchObject({ seat: "A2", player: { id: 1 } });
    expect(cells[1]![3]!.player!.id).toBe(2);
    expect(cells[1]![0]!.player).toBeNull();
  });
  it("moves, unseats and swaps", () => {
    const players = [p(1, "A", "A1"), p(2, "A", "A2"), p(3, "B")];
    expect(moveAssignments(players, 3, "B1")).toEqual([{ playerId: 3, seat: "B1" }]);
    expect(moveAssignments(players, 1, "A2")).toEqual([{ playerId: 1, seat: "A2" }, { playerId: 2, seat: "A1" }]);
    expect(moveAssignments(players, 3, "A1")).toEqual([{ playerId: 3, seat: "A1" }, { playerId: 1, seat: "" }]);
    expect(moveAssignments(players, 1, "")).toEqual([{ playerId: 1, seat: "" }]);
    expect(moveAssignments(players, 99, "B1")).toEqual([]);
  });
  it("fills a team along a row, skipping taken seats", () => {
    const players = [p(1, "A"), p(2, "A"), p(3, "A", "B2"), p(4, "B", "B3")];
    expect(planTeamFill(grid, players, "A", "B1")).toEqual([{ playerId: 1, seat: "B1" }, { playerId: 2, seat: "B4" }]);
    expect(planTeamFill(grid, [p(1, "A"), p(2, "A"), p(3, "A")], "A", "A3")).toEqual([{ playerId: 1, seat: "A3" }, { playerId: 2, seat: "A4" }]);
    expect(planTeamFill(grid, players, "A", "Z9")).toEqual([]);
  });
  it("tags and shades teams", () => {
    expect(teamTag("Team Vitality")).toBe("TEA");
    expect(teamShade("B", ["A", "B"])).toBe(66);
    expect(teamShade("?", ["A"])).toBe(88);
  });
});
