import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  // The shared package is TypeScript source: bundle it into the agent build.
  noExternal: ["@rcon/shared"],
  // Keep "node:" specifiers as written.
  removeNodeProtocol: false,
});
