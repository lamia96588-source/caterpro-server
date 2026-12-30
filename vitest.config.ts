import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The files share one database and one key server port
    fileParallelism: false,
    globalSetup: "tests/database.ts",
    hookTimeout: 60_000,
    env: { DB_NAME: "caterpro_test", CLIENT_URL: "http://localhost:43110" },
  },
});
