import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  // The shared package is TypeScript source: bundle it into the server build.
  noExternal: ["@rcon/shared"],
  // node:sqlite only exists with the "node:" prefix.
  removeNodeProtocol: false,
});
