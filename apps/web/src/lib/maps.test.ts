import { describe, expect, it } from "vitest";
import { cleanMapName, mapCatalog, mapImage, prettyMap } from "./maps";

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
  it("lists every game", () => {
    for (const g of ["cs16", "css", "cs2"] as const) expect(mapCatalog(g).length).toBeGreaterThan(20);
  });
});
