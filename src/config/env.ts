import "dotenv/config";
import { z } from "zod";

/** An empty line in `.env` counts as "not set". */
const optional = z.string().trim().optional().transform((value) => value || undefined);

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(5050),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is missing"),
  DB_NAME: z.string().min(1).default("caterpro"),
  CLIENT_URL: z.url().transform((url) => url.replace(/\/+$/, "")),
  // Without these the site still runs, and payment or chat says it is not set up
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional.transform((value) => value ?? "gemini-3.8-flash"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Environment is not set up correctly:\n${problems}`);
}

export const env = parsed.data;
