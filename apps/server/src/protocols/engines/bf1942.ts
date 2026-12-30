import type { ProtocolDriver } from "../types.js";

export const bf1942Driver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
