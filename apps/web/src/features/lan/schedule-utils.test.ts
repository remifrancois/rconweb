import { describe, expect, it } from "vitest";
import type { LanScheduleItem } from "@rcon/shared";
import { classifySchedule, minutesUntil } from "./schedule-utils";

const item = (id: number, at: string): LanScheduleItem => ({ id, eventId: 1, at, title: `i${id}`, kind: "custom", description: "", tournamentId: null, matchId: null, announceMin: null, announcedAt: null });
const items = [item(3, "2030-01-01T12:00:00Z"), item(1, "2030-01-01T10:00:00Z"), item(2, "2030-01-01T11:00:00Z"), item(4, "2030-01-01T13:00:00Z")];
const phases = (now: string) => classifySchedule(items, new Date(now)).map((x) => `${x.item.id}:${x.phase}`);

describe("classifySchedule", () => {
  it("sorts by time and marks now / next / later", () => {
    expect(phases("2030-01-01T09:00:00Z")).toEqual(["1:next", "2:later", "3:later", "4:later"]);
    expect(phases("2030-01-01T11:30:00Z")).toEqual(["1:past", "2:now", "3:next", "4:later"]);
    expect(phases("2030-01-01T12:00:00Z")).toEqual(["1:past", "2:past", "3:now", "4:next"]);
  });
  it("keeps the last item running for an hour only", () => {
    expect(phases("2030-01-01T13:30:00Z")[3]).toBe("4:now");
    expect(phases("2030-01-01T14:30:00Z")[3]).toBe("4:past");
    expect(classifySchedule([], new Date())).toEqual([]);
  });
  it("counts minutes", () => {
    expect(minutesUntil("2030-01-01T10:10:00Z", new Date("2030-01-01T10:00:20Z"))).toBe(10);
  });
});
