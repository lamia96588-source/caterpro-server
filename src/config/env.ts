import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(5050),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is missing"),
  DB_NAME: z.string().min(1).default("caterpro"),
  CLIENT_URL: z.url().transform((url) => url.replace(/\/+$/, "")),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Environment is not set up correctly:\n${problems}`);
}

export const env = parsed.data;
