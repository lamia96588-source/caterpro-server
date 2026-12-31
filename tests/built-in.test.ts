import request from "supertest";
import { ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { packages } from "../src/db/collections.js";
import { answerFromCatalogue } from "../src/modules/assistant/built-in.js";
import type { CatalogueItem } from "../src/modules/assistant/catalogue.js";
import { hasOnlyRealPrices } from "../src/modules/assistant/prices.js";
import { seedPackages } from "../src/scripts/seed-data.js";
import { clearTestData, makePackage, startTestData } from "./helpers.js";

const catalogue: CatalogueItem[] = seedPackages.map((item, index) => ({
  _id: new ObjectId(),
  code: `P${index + 1}`,
  name: item.name,
  summary: item.summary,
  image: "",
  pricePerPerson: item.price,
  minGuests: item.minGuests,
  menu: item.menu.map(([name, course, description]) => ({ name, course, description })),
  extras: item.extras,
  category: { name: item.category, slug: item.category },
}));

/** Every answer in this file must also pass the price check that Gemini answers get. */
function ask(...texts: string[]) {
  const answer = answerFromCatalogue(texts.map((text) => ({ role: "user", text })), catalogue);
  expect(hasOnlyRealPrices(answer.reply, { catalogue, guests: answer.guests, asked: texts })).toBe(true);
  const names = answer.packages.map((code) => catalogue.find((item) => item.code === code)!.name);
  return { ...answer, names };
}

describe("The chat without a Gemini key", () => {
  it("recommends only packages that fit the event, guests and budget", () => {
    const answer = ask("A birthday party for 80 guests, budget 40,000 BDT");
    expect(answer).toMatchObject({ guests: 80, names: ["Birthday Bash Platter", "Little Stars Party"] });
    expect(answer.reply).toContain("BDT 38,400");
    expect(ask("office lunch for 50 people under 10k").reply).toContain("Nothing matches");
    expect(ask("Birthday, 80 guests, 400 taka per person").names).toEqual(["Little Stars Party"]);
    expect(ask("wedding for 200 guests, 2 lakh taka").names).toEqual(["Royal Kacchi Feast", "Classic Reception Dinner"]);
    expect(ask("জন্মদিন, ৮০ জন, ৪০০০০ টাকা").names).toHaveLength(2);
  });

  it("remembers earlier messages and lets the customer change them", () => {
    expect(ask("I plan a wedding").reply).toMatch(/How many guests/);
    expect(ask("I plan a wedding", "120").names).toEqual(["Classic Reception Dinner"]);
    expect(ask("I plan a wedding", "120 guests", "Now 160 people").guests).toBe(160);
  });

  it("names the closest package and what is different", () => {
    const answer = ask("wedding for 40 guests, budget 50000 taka");
    expect(answer.names).toEqual(["Classic Reception Dinner"]);
    expect(answer.reply).toContain("at least 100 guests");
  });

  it("starts with the lowest price when asked for a cheap one", () => {
    expect(ask("Which package is the cheapest?").names[0]).toBe("Conference Coffee Break");
  });

  it("does not read a date as a guest count", () => {
    expect(ask("Can I book for 25 December?").guests).toBe(0);
    expect(ask("Wedding on 15 January 2027 for 150 guests").guests).toBe(150);
  });

  it("follows food wishes", () => {
    expect(ask("I want something with ilish").names).toEqual(["Ghoroa Bangla Table"]);
    expect(ask("family dinner, no beef").names).toEqual(["Ghoroa Bangla Table"]);
  });

  it("explains packages and booking", () => {
    expect(ask("What is in your wedding packages?").reply).toContain("Mutton Kacchi Biryani");
    expect(ask("Tell me about Garden Grill Evening").reply).toContain("Butter Naan");
    expect(ask("When do I have to pay?").reply).toMatch(/nothing in advance/);
    expect(ask("Can I get a discount?").reply).toMatch(/fixed/);
    expect(ask("Is Friday available?").reply).toMatch(/cannot see/);
    expect(ask("Who won the football match?").reply).toMatch(/only help with catering/);
    expect(ask("What is CaterPro?").names).toEqual([]);
    expect(ask("Hello").names).toEqual([]);
  });
});

describe("The chat endpoint without a Gemini key", () => {
  const key = env.GEMINI_API_KEY;
  beforeAll(async () => {
    env.GEMINI_API_KEY = undefined;
    await startTestData();
    await packages.insertMany([
      makePackage({ name: "Open Feast", pricePerPerson: 480, minGuests: 30 }),
      makePackage({ name: "Secret Feast", isHidden: true }),
    ]);
  });
  afterAll(async () => {
    env.GEMINI_API_KEY = key;
    await clearTestData();
  });

  it("answers with real packages and never shows a hidden one", async () => {
    const { body } = await request(app)
      .post("/api/assistant")
      .send({ messages: [{ role: "user", text: "Which package for 80 guests, budget 40000 BDT?" }] })
      .expect(200);
    expect(body.data.packages).toHaveLength(1);
    expect(body.data.packages[0]).toMatchObject({ name: "Open Feast", total: 38_400 });
  });
});
