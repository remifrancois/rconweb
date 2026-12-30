import type { ProtocolDriver } from "../types.js";

export const quakeworldDriver: ProtocolDriver = {
  batch: false,
  client() {
    throw new Error("Not implemented yet");
  },
};
