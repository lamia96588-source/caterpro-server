import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The files share one database and one key server port
    fileParallelism: false,
    globalSetup: "tests/database.ts",
    hookTimeout: 60_000,
    env: {
      DB_NAME: "caterpro_test",
      CLIENT_URL: "http://localhost:43110",
      // Made up. The tests answer in place of Stripe and Gemini.
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_WEBHOOK_SECRET: "whsec_fake",
      GEMINI_API_KEY: "fake",
      GEMINI_MODEL: "",
    },
  },
});
