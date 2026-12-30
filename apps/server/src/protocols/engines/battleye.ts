import type { ProtocolDriver } from "../types.js";

export const battleyeDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
