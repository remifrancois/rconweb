import type { ProtocolDriver } from "../types.js";

export const punkbusterDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
