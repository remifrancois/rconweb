import { type TournamentFormat } from "@rcon/shared";
import { type TournamentInput } from "@/lib/api";
import { type TKey } from "@/lib/i18n";
import type { Dispatch, SetStateAction } from "react";

export type SetDraft = Dispatch<SetStateAction<TournamentInput>>;
export type SetOption = <K extends keyof TournamentInput["options"]>(k: K, v: TournamentInput["options"][K]) => void;
export type SetSetting = <K extends keyof TournamentInput["settings"]>(k: K, v: TournamentInput["settings"][K]) => void;

export const FORMAT_LABEL: Record<TournamentFormat, TKey> = {
  "single-elim": "tournaments.format.singleElim",
  "double-elim": "tournaments.format.doubleElim",
  "round-robin": "tournaments.format.roundRobin",
  swiss: "tournaments.format.swiss",
};

export const blank = (): TournamentInput => ({
  name: "",
  game: "cs2",
  format: "single-elim",
  teams: [],
  options: { bestOf: 1, mapPool: ["de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_dust2", "de_train"], thirdPlace: false, grandFinalReset: true, groups: 1 },
  settings: { presetId: "5v5", knife: true, serverIds: [], password: "", record: false, autoAdvance: true, playersPerTeam: 5 },
  lanEventId: null,
});

