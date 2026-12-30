import type { ProtocolDriver } from "../types.js";

export const mohDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
