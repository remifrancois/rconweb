import { describe, expect, it } from "vitest";
import { cleanMapName, mapCatalog, mapImage, mapParts, prettyMap } from "./maps";

describe("maps", () => {
  it("normalises map names from servers", () => {
    expect(cleanMapName("workshop/123456/DE_Dust2")).toBe("de_dust2");
    expect(cleanMapName("de_inferno.bsp")).toBe("de_inferno");
  });
  it("prettifies names", () => {
    expect(prettyMap("de_dust2")).toBe("Dust2");
    expect(prettyMap("ar_pool_day")).toBe("Pool day");
    expect(prettyMap("aim")).toBe("Aim");
  });
  it("returns a picture only for maps in the catalog of that game", () => {
    expect(mapImage("cs2", "de_mirage")).toMatch(/maps\/cs2\/de_mirage\.jpg$/);
    expect(mapImage("cs2", "de_unknown_custom")).toBeNull();
    expect(mapImage("cs2", undefined)).toBeNull();
    expect(mapImage("cs16", "WORKSHOP/1/de_dust2")).toMatch(/maps\/cs16\/de_dust2\.jpg$/);
  });
  it("borrows another game's picture when this game has none", () => {
    expect(mapImage("css", "de_mirage")).toMatch(/maps\/cs2\/de_mirage\.jpg$/);
    expect(mapImage("cs2", "cs_assault")).toMatch(/maps\/css\/cs_assault\.jpg$/);
  });
  it("has no pictures for the other games and never throws", () => {
    for (const g of ["tf2", "l4d2", "gmod", "q3a", "ql", "minecraft", "ut99", "ut2004", "wc3", "fortnite"] as const) {
      expect(mapImage(g, "de_dust2"), g).toBeNull();
      expect(mapImage(g, "q3dm17"), g).toBeNull();
      expect(mapImage(g, undefined), g).toBeNull();
      expect(mapCatalog(g), g).toEqual([]);
    }
    expect(prettyMap("foy_warfare", "hll")).toBe("Foy warfare");
    expect(prettyMap("battle_of_britain", "bf1942")).toBe("Battle of britain");
    expect(prettyMap("MP_Siege", "bf4")).toBe("Siege");
    expect(mapParts("dalian_plant", "bf2")).toEqual({ type: null, name: "dalian_plant" });
    expect(prettyMap("q3dm17")).toBe("Q3dm17");
    expect(prettyMap("Echo Isles")).toBe("Echo isles");
  });
  it("lists every game", () => {
    for (const g of ["cs16", "css", "cs2"] as const) expect(mapCatalog(g).length).toBeGreaterThan(20);
  });
});
