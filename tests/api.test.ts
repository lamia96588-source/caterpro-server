import { createServer, type Server } from "node:http";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { closeDb, db } from "../src/db/client.js";
import {
  categories,
  createIndexes,
  packages,
  users,
  type PackageDoc,
  type Role,
} from "../src/db/collections.js";

const CLIENT_URL = "http://localhost:43110";
let keyServer: Server;
let privateKey: CryptoKey;
const ids = {} as Record<Role, ObjectId>;
const categoryId = new ObjectId();
const now = new Date();

const makePackage = (changes: Partial<PackageDoc> = {}): PackageDoc => ({
  _id: new ObjectId(),
  managerId: ids.manager,
  categoryId,
  name: "Test Feast",
  summary: "Short text",
  description: "Long text",
  images: ["/images/a.webp"],
  pricePerPerson: 500,
  minGuests: 20,
  menu: [{ id: "1", name: "Polao", description: "Rice", course: "Main Course" }],
  extras: [],
  isFeatured: false,
  isAvailable: true,
  isHidden: false,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  ...changes,
});

async function tokenFor(
  id: ObjectId,
  { issuer = CLIENT_URL, audience = "caterpro-api", expires = "5m", key = privateKey } = {},
) {
  const token = await new SignJWT({ role: "admin" }) // a role claim must be ignored
    .setProtectedHeader({ alg: "EdDSA", kid: "test" })
    .setSubject(id.toHexString())
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);
  return `Bearer ${token}`;
}

beforeAll(async () => {
  const pair = await generateKeyPair("EdDSA");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "test", alg: "EdDSA" };
  keyServer = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((done) => keyServer.listen(43110, done));

  await createIndexes();
  for (const role of ["customer", "manager", "admin"] as const) {
    ids[role] = new ObjectId();
    await users.insertOne({
      _id: ids[role],
      name: `Test ${role}`,
      email: `${role}@example.test`,
      role,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  }
  await categories.insertOne({
    _id: categoryId,
    name: "Wedding",
    slug: "wedding",
    description: "Wedding food",
    image: "/images/w.webp",
    createdAt: now,
  });
});

afterAll(async () => {
  await db.dropDatabase();
  await closeDb();
  keyServer.close();
});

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
