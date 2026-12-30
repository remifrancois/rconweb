import { describe, expect, it } from "vitest";
import { STEAM_APP_IDS } from "@rcon/shared";
import { DOC_OSES, setupGuide } from "./setup-guide";
import { DOC_GAMES } from "./types";

const code = (...a: Parameters<typeof setupGuide>) => setupGuide(...a).map((s) => s.code?.value ?? "").join("\n");

describe("server setup guide", () => {
  it("installs the same Steam apps as the server manager", () => {
    for (const game of DOC_GAMES) for (const os of DOC_OSES) expect(code(game, os)).toContain(`+app_update ${STEAM_APP_IDS[game]} `);
  });
  it("uses the paths of each system", () => {
    expect(code("cs2", "windows")).not.toMatch(/~\/|sudo/);
    expect(code("css", "linux")).not.toMatch(/C:\\|\.exe/);
    expect(setupGuide("cs2", "windows").find((s) => s.code?.file)?.code?.file).toBe("C:\\cs2-server\\game\\csgo\\cfg\\server.cfg");
  });
});
