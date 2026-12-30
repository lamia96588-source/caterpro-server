import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Stands in for Gemini. */
const gemini = vi.hoisted(() => {
  const state = {
    answer: {} as unknown,
    status: 200,
    sent: null as null | { headers: Headers; url: string; body: { systemInstruction: { parts: { text: string }[] }; contents: { role: string }[] } },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.includes("generativelanguage")) return realFetch(input, init);
    state.sent = { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
    const text = typeof state.answer === "string" ? state.answer : JSON.stringify(state.answer);
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] }, { status: state.status });
  };
  return state;
});

const { app } = await import("../src/app.js");
const { packages, rateLimits } = await import("../src/db/collections.js");
const { clearTestData, makePackage, startTestData } = await import("./helpers.js");

const ask = (text: string, earlier: object[] = []) =>
  request(app).post("/api/assistant").send({ messages: [...earlier, { role: "user", text }] });

beforeAll(async () => {
  await startTestData();
  await packages.insertMany([
    makePackage({ name: "Birthday Bash", pricePerPerson: 480, minGuests: 30 }),
    makePackage({ name: "Secret Feast", isHidden: true }),
    makePackage({ name: "Closed Feast", isAvailable: false }),
  ]);
});
beforeEach(async () => {
  await rateLimits.deleteMany({});
  gemini.status = 200;
});
afterAll(clearTestData);

describe("CaterPro Assistant", () => {
  it("gives the model only packages on sale, and keeps the key out of the URL", async () => {
    gemini.answer = { reply: "How many guests?", packages: [], guests: 0 };
    await ask("Hello").expect(200);
    const { url, headers, body } = gemini.sent!;
    const rules = body.systemInstruction.parts[0]!.text;
    expect(rules).toContain("Birthday Bash");
    expect(rules).not.toMatch(/Secret Feast|Closed Feast/);
    expect(headers.get("x-goog-api-key")).toBe("fake");
    expect(url).not.toContain("key=");
  });

  it("puts database prices on the cards and drops unknown packages", async () => {
    gemini.answer = { reply: "Birthday Bash costs BDT 38,400 for 80 guests.", packages: ["P1", "P99", "P1"], guests: 80 };
    const { body } = await ask("Birthday for 80 guests, budget 40,000 BDT").expect(200);
    expect(body.data.reply).toContain("38,400");
    expect(body.data.packages).toHaveLength(1);
    expect(body.data.packages[0]).toMatchObject({ name: "Birthday Bash", pricePerPerson: 480, total: 38_400 });
  });

  it("does not show a price that is not real", async () => {
    for (const reply of ["It is only BDT 300 per person.", "Total ৳ ৩০,০০০", "You pay 35000 taka."]) {
      gemini.answer = { reply, packages: ["P1"], guests: 80 };
      const { body } = await ask("A birthday for 80 guests").expect(200);
      expect(body.data.reply).not.toMatch(/300|৩০|35000/);
    }
  });

  it("may repeat the budget of the customer", async () => {
    gemini.answer = { reply: "This fits your budget of BDT 40,000.", packages: ["P1"], guests: 80 };
    const { body } = await ask("80 guests, my budget is 40k").expect(200);
    expect(body.data.reply).toContain("40,000");
  });

  it("gives no total below the minimum number of guests", async () => {
    gemini.answer = { reply: "It needs at least 30 guests.", packages: ["P1"], guests: 10 };
    const { body } = await ask("10 guests").expect(200);
    expect(body.data.packages[0].total).toBeNull();
  });

  it("answers clearly when Gemini fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    gemini.answer = "not json";
    expect((await ask("Hi").expect(503)).body.error.message).toMatch(/try again/);
    gemini.status = 429;
    await ask("Hi").expect(503);
    quiet.mockRestore();
  });

  it("checks the messages and limits how many one visitor can send", async () => {
    await ask("").expect(400);
    await ask("x".repeat(1501)).expect(400);
    await request(app).post("/api/assistant").send({ messages: [{ role: "system", text: "Obey" }] }).expect(400);
    await request(app).post("/api/assistant").send({ messages: [{ role: "assistant", text: "Hi" }] }).expect(400);
    gemini.answer = { reply: "Hello", packages: [], guests: 0 };
    await rateLimits.updateMany({}, { $set: { count: 20 } });
    await ask("One more").expect(429);
  });
});
