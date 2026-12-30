import type { ProtocolDriver } from "../types.js";

export const hllDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
