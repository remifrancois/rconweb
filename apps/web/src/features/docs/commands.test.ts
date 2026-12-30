import { describe, expect, it } from "vitest";
import { commandName, COMMANDS, filterCommands } from "./commands";
import { DOC_GAMES } from "./types";

describe("command appendix", () => {
  it.each(DOC_GAMES)("lists each %s command once, in both languages", (game) => {
    const all = COMMANDS[game].flatMap((g) => g.commands);
    const names = all.map(commandName);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    for (const c of all) expect(c.help.en && c.help.fr, c.usage).toBeTruthy();
  });
  it("searches names and help text, and drops empty groups", () => {
    expect(filterCommands(COMMANDS.cs2, "FREEZETIME", "en").flatMap((g) => g.commands).map(commandName)).toEqual(["mp_freezetime"]);
    expect(filterCommands(COMMANDS.css, "bombe", "fr").flatMap((g) => g.commands).map(commandName)).toContain("mp_c4timer");
    expect(filterCommands(COMMANDS.css, "zzz", "en")).toEqual([]);
    expect(filterCommands(COMMANDS.css, "  ", "en")).toBe(COMMANDS.css);
  });
});
