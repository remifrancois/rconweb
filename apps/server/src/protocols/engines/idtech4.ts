import type { ProtocolDriver } from "../types.js";

export const idtech4Driver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
