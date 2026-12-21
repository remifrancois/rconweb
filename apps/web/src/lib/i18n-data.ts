import type { ActionParam, BuiltinPreset, QuickAction } from "@rcon/shared";
import type { TxFn } from "./i18n";

/**
 * Translations for UI text that ships as data from @rcon/shared or the server
 * (quick actions, built-in presets, tournament match labels). Every helper falls
 * back to the original English text when the dictionary has no entry, so a new
 * action or preset still shows up, just untranslated.
 */

export const actionLabel = (tx: TxFn, a: Pick<QuickAction, "id" | "label">) => tx(`qa.${a.id}.label`, a.label);
export const actionDescription = (tx: TxFn, a: Pick<QuickAction, "id" | "description">) => tx(`qa.${a.id}.description`, a.description);
export const paramLabel = (tx: TxFn, actionId: string, p: Pick<ActionParam, "name" | "label">) => tx(`qa.${actionId}.params.${p.name}`, p.label);
export const optionLabel = (tx: TxFn, actionId: string, paramName: string, o: { value: string; label: string }) =>
  tx(`qa.${actionId}.options.${paramName}_${o.value || "auto"}`, o.label);

export const presetName = (tx: TxFn, p: Pick<BuiltinPreset, "id" | "name">) => tx(`presetData.${p.id}.name`, p.name);
export const presetDescription = (tx: TxFn, p: Pick<BuiltinPreset, "id" | "description">) => tx(`presetData.${p.id}.description`, p.description);

/** Tournament match labels are generated in English by the shared engine ("Upper semifinal 1"...). */
const MATCH_LABELS: [RegExp, string][] = [
  [/^Upper final$/, "bracketLabel.upperFinal"],
  [/^Upper semifinal (\d+)$/, "bracketLabel.upperSemi"],
  [/^Upper quarterfinal (\d+)$/, "bracketLabel.upperQuarter"],
  [/^Upper round (\d+) - Match (\d+)$/, "bracketLabel.upperRound"],
  [/^Lower final$/, "bracketLabel.lowerFinal"],
  [/^Lower round (\d+) - Match (\d+)$/, "bracketLabel.lowerRound"],
  [/^Final$/, "bracketLabel.final"],
  [/^Semifinal (\d+)$/, "bracketLabel.semi"],
  [/^Quarterfinal (\d+)$/, "bracketLabel.quarter"],
  [/^Round (\d+) - Match (\d+)$/, "bracketLabel.round"],
  [/^Round (\d+) - Bye$/, "bracketLabel.bye"],
  [/^Third place match$/, "bracketLabel.thirdPlace"],
  [/^Grand final$/, "bracketLabel.grandFinal"],
  [/^Grand final reset$/, "bracketLabel.grandFinalReset"],
  [/^Group (\S+) - Round (\d+) - Match (\d+)$/, "bracketLabel.group"],
];

export function matchLabel(tx: TxFn, label: string): string {
  for (const [re, key] of MATCH_LABELS) {
    const m = re.exec(label);
    if (m) {
      const [, a = "", b = "", c = ""] = m;
      return tx(key, label, { a, b, c });
    }
  }
  return label;
}
