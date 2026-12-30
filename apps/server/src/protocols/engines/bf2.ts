import type { ProtocolDriver } from "../types.js";

export const bf2Driver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
