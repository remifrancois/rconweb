import type { ProtocolDriver } from "../types.js";

export const rustDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
