import type { ProtocolDriver } from "../types.js";

export const frostbiteDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
