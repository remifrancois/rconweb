import type { ProtocolDriver } from "../types.js";

export const gbxDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
