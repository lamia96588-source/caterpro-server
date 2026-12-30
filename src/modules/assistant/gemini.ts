import { z } from "zod";
import { env } from "../../config/env.js";
import { unavailable } from "../../http/errors.js";

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const answerSchema = z.object({
  reply: z.string().trim().min(1),
  packages: z.array(z.string()),
  guests: z.number().int().min(0).max(10_000),
});

const responseJsonSchema = {
  type: "object",
  properties: {
    reply: { type: "string", description: "The answer shown to the customer, in plain text." },
    packages: {
      type: "array",
      items: { type: "string" },
      description: "Codes of the packages you recommend or explain, best first. At most 3.",
    },
    guests: {
      type: "integer",
      description: "Number of guests the customer has given. 0 if they have not said.",
    },
  },
  required: ["reply", "packages", "guests"],
};

const responseBody = z.object({
  candidates: z.array(
    z.object({
      content: z.object({
        parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })),
      }),
    }),
  ),
});

const BUSY = "The assistant could not answer just now. Please try again in a moment.";

/** The key stays on the server and goes in a header, so it never lands in a URL log. */
export async function askGemini(instructions: string, messages: ChatMessage[]) {
  if (!env.GEMINI_API_KEY) throw unavailable("The assistant is not switched on yet.");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents: messages.map(({ role, text }) => ({
            role: role === "user" ? "user" : "model",
            parts: [{ text }],
          })),
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema,
            maxOutputTokens: 4096,
            thinkingConfig: { thinkingLevel: "LOW" },
          },
        }),
        signal: AbortSignal.timeout(25_000),
      },
    );
    if (!res.ok) throw new Error(`Gemini answered ${res.status}: ${(await res.text()).slice(0, 300)}`);

    const { candidates } = responseBody.parse(await res.json());
    const text = candidates[0]?.content.parts
      .filter((part) => !part.thought)
      .map((part) => part.text ?? "")
      .join("");
    return answerSchema.parse(JSON.parse(text ?? ""));
  } catch (error) {
    // Limits, timeouts, blocked answers and broken JSON all look the same to a visitor
    console.error("The assistant failed", error);
    throw unavailable(BUSY);
  }
}
