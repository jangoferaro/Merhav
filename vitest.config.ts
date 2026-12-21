import { defineConfig } from "vitest/config";
import path from "path";
import os from "os";

const templateRoot = path.resolve(import.meta.dirname);

export default defineConfig({
  root: templateRoot,
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "client", "src"),
      "@shared": path.resolve(templateRoot, "shared"),
    },
  },
  test: {
    environment: "node",
    // Tests cover both markets in one process.
    // CREATIVE_FREEDOM off: the request baselines were captured before it; freedomDefault.test.ts covers the release default.
    // BIZ_PAYMENTS: the payment tests cover the screen as built; payOff.test.ts covers the release default (off).
    env: { MARKET: "multi", BIZ_PAYMENTS: "on", CREATIVE_FREEDOM: "off", DATA_DIR: path.join(os.tmpdir(), "beesness-test-data") },
    include: [
      "server/**/*.test.ts",
      "server/**/*.spec.ts",
      "client/src/**/*.test.ts",
      "client/src/**/*.spec.ts",
    ],
  },
});
