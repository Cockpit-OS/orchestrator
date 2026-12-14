import { createRequire } from "node:module";
import { dirname } from "node:path";
import { defineConfig } from "vitest/config";

// In the plugin host React is a peer. Tests must share the renderer’s instance.
const renderer = createRequire(import.meta.resolve("react-dom"));

export default defineConfig({
  resolve: {
    alias: { react: dirname(renderer.resolve("react/package.json")) },
  },
  test: {
    include: ["tests/**/*.spec.ts"],
    environment: "node",
  },
});
