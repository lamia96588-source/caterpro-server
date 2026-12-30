import { generateKeyPair } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { packages, users } from "../src/db/collections.js";
import {
  categoryId,
  clearTestData,
  ids,
  makePackage,
  now,
  startTestData,
  tokenFor,
} from "./helpers.js";

beforeAll(startTestData);
afterAll(clearTestData);

describe("public packages", () => {
  it("shows only packages that can be booked, with working page numbers", async () => {
    const hidden = makePackage({ isHidden: true });
    const archived = makePackage({ archivedAt: now });
    await packages.insertMany([
      ...Array.from({ length: 4 }, () => makePackage()),
      makePackage({ isAvailable: false }),
      hidden,
      archived,
    ]);

    const first = await request(app).get("/api/packages?limit=3").expect(200);
    const second = await request(app).get("/api/packages?limit=3&page=2").expect(200);
    expect(first.body.meta).toEqual({ page: 1, limit: 3, total: 4, pages: 2 });
    expect(first.body.data).toHaveLength(3);
    expect(second.body.data).toHaveLength(1);
    expect(first.body.data[0].category.name).toBe("Wedding");

    await request(app).get(`/api/packages/${hidden._id}`).expect(404);
    await request(app).get(`/api/packages/${archived._id}`).expect(404);
    const list = await request(app).get("/api/categories").expect(200);
    expect(list.body.data[0].packageCount).toBe(4);
  });

  it("returns 404 for a malformed id and falls back on a bad page", async () => {
    await request(app).get("/api/packages/not-an-id").expect(404);
    const res = await request(app).get("/api/packages?page=-5&limit=9999").expect(200);
    expect(res.body.meta.page).toBe(1);
  });
});

describe("package search", () => {
  const names = async (query: string) => {
    const res = await request(app).get(`/api/packages?${query}`).expect(200);
    return res.body.data.map((item: { name: string }) => item.name);
  };

  beforeAll(async () => {
    await packages.deleteMany({});
    await packages.insertMany([
      makePackage({ name: "Royal Kacchi", pricePerPerson: 900 }),
      makePackage({ name: "Office Lunch (50%)", pricePerPerson: 300, categoryId: new ObjectId() }),
      makePackage({ name: "Kacchi Lite", pricePerPerson: 600 }),
      makePackage({ name: "Hidden Kacchi", isHidden: true }),
    ]);
  });

  it("filters by name, category and price, and sorts by price", async () => {
    expect(await names("search=kacchi&sort=price-asc")).toEqual(["Kacchi Lite", "Royal Kacchi"]);
    expect(await names("sort=price-desc")).toEqual(["Royal Kacchi", "Kacchi Lite", "Office Lunch (50%)"]);
    expect(await names("category=wedding&minPrice=700&maxPrice=")).toEqual(["Royal Kacchi"]);
    expect(await names("minPrice=300&maxPrice=600&sort=price-asc")).toEqual(["Office Lunch (50%)", "Kacchi Lite"]);
    expect(await names("category=unknown")).toEqual([]);
  });

  it("treats special characters as text and ignores broken values", async () => {
    expect(await names("search=(50%25)")).toEqual(["Office Lunch (50%)"]);
    expect(await names("search=.*")).toEqual([]);
    expect(await names("minPrice=abc&sort=evil&search[$ne]=x")).toHaveLength(3);
  });
});

describe("token checks", () => {
  it("rejects missing, forged, expired and wrong-audience tokens", async () => {
    const other = await generateKeyPair("EdDSA");
    const bad = [
      "",
      "Bearer nonsense",
      await tokenFor(ids.customer, { key: other.privateKey }),
      await tokenFor(ids.customer, { expires: "-1m" }),
      await tokenFor(ids.customer, { audience: "another-app" }),
      await tokenFor(ids.customer, { issuer: "https://evil.example" }),
      await tokenFor(new ObjectId()),
    ];
    for (const header of bad) {
      await request(app).get("/api/account").set("Authorization", header).expect(401);
    }
  });

  it("returns the account of the token owner", async () => {
    const res = await request(app)
      .get("/api/account")
      .set("Authorization", await tokenFor(ids.customer))
      .expect(200);
    expect(res.body.data).toMatchObject({ email: "customer@example.test", role: "customer" });
  });

  it("blocks a deactivated account even while its token is valid", async () => {
    const auth = await tokenFor(ids.manager);
    await users.updateOne({ _id: ids.manager }, { $set: { status: "inactive" } });
    await request(app).get("/api/account").set("Authorization", auth).expect(403);
    await users.updateOne({ _id: ids.manager }, { $set: { status: "active" } });
    await request(app).get("/api/account").set("Authorization", auth).expect(200);
  });
});

describe("roles", () => {
  const input = { name: "Holud Night", description: "Food for holud events", image: "/images/h.webp" };

  it("lets only an admin create a category, whatever the token claims", async () => {
    for (const role of ["customer", "manager"] as const) {
      await request(app)
        .post("/api/admin/categories")
        .set("Authorization", await tokenFor(ids[role]))
        .send(input)
        .expect(403);
    }
    const auth = await tokenFor(ids.admin);
    await request(app).post("/api/admin/categories").set("Authorization", auth).send(input).expect(201);
    await request(app).post("/api/admin/categories").set("Authorization", auth).send(input).expect(409);
  });

  it("does not delete a category that packages still use", async () => {
    await request(app)
      .delete(`/api/admin/categories/${categoryId}`)
      .set("Authorization", await tokenFor(ids.admin))
      .expect(409);
  });

  it("does not let a user change their own role", async () => {
    const auth = await tokenFor(ids.customer);
    await request(app).patch("/api/account").set("Authorization", auth).send({ role: "admin" }).expect(400);
    const res = await request(app)
      .patch("/api/account")
      .set("Authorization", auth)
      .send({ name: "New Name", phone: "+880 1700-000000" })
      .expect(200);
    expect(res.body.data).toMatchObject({ name: "New Name", role: "customer" });

    const bad = await request(app).patch("/api/account").set("Authorization", auth).send({ phone: "abc" }).expect(400);
    expect(bad.body.error.fields.phone).toBe("Enter a valid phone number.");
  });
});

describe("contact form", () => {
  const message = {
    name: "Rafi",
    email: "rafi@example.test",
    topic: "partner",
    message: "I run a kitchen in Uttara and want to join.",
  };

  it("saves a valid message and explains what is wrong with a bad one", async () => {
    await request(app).post("/api/contact").send(message).expect(201);
    expect(await db.collection("contactMessages").countDocuments()).toBe(1);

    const bad = await request(app)
      .post("/api/contact")
      .send({ ...message, email: "nope", message: "short" })
      .expect(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(["email", "message"]);
  });
});
