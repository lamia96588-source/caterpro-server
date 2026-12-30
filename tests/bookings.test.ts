import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { bookings, packages, users } from "../src/db/collections.js";
import { clearTestData, ids, makePackage, now, startTestData, tokenFor } from "./helpers.js";

const dayFromNow = (days: number) =>
  new Date(Date.now() + 6 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

const feast = makePackage({ name: "Royal Feast", pricePerPerson: 500, minGuests: 50 });
const input = {
  packageId: feast._id.toHexString(),
  eventType: "Wedding",
  eventDate: dayFromNow(10),
  eventTime: "19:00",
  guests: 100,
  location: "House 5, Road 27, Dhanmondi",
  phone: "+880 1700-000000",
};
let customer: string;
let stranger: string;

const book = (changes: object = {}, auth = customer) =>
  request(app).post("/api/bookings").set("Authorization", auth).send({ ...input, ...changes });

beforeAll(async () => {
  await startTestData();
  feast.managerId = ids.manager;
  await packages.insertOne(feast);
  const strangerId = new ObjectId();
  await users.insertOne({
    _id: strangerId, name: "Stranger", email: "stranger@example.test",
    role: "customer", status: "active", createdAt: now, updatedAt: now,
  });
  customer = await tokenFor(ids.customer);
  stranger = await tokenFor(strangerId);
});
afterAll(clearTestData);

describe("booking a package", () => {
  it("takes the price from the database and saves the event time in Dhaka", async () => {
    const { body } = await book().expect(201);
    expect(body.data).toMatchObject({ totalAmount: 50_000, status: "pending", paymentStatus: "pending" });
    expect(body.data.eventAt).toBe(`${input.eventDate}T13:00:00.000Z`);
  });

  it("refuses any price, total or status from the browser", async () => {
    for (const extra of [{ totalAmount: 1 }, { pricePerPerson: 1 }, { status: "completed" }, { paymentStatus: "paid" }]) {
      await book(extra).expect(400);
    }
  });

  it("explains invalid guests and dates", async () => {
    const cases = [
      [{ guests: 49 }, "guests"],
      [{ guests: 10.5 }, "guests"],
      [{ eventDate: dayFromNow(0) }, "eventDate"],
      [{ eventDate: dayFromNow(400) }, "eventDate"],
      [{ eventDate: "2027-02-31" }, "eventDate"],
      [{ location: "x" }, "location"],
    ] as const;
    for (const [changes, field] of cases) {
      const { body } = await book(changes).expect(400);
      expect(body.error.fields).toHaveProperty(field);
    }
    await book({ eventDate: dayFromNow(1) }).expect(201);
  });

  it("is only for logged-in customers and packages that are on sale", async () => {
    await request(app).post("/api/bookings").send(input).expect(401);
    await book({}, await tokenFor(ids.manager)).expect(403);
    const hidden = makePackage({ isHidden: true });
    await packages.insertOne(hidden);
    await book({ packageId: hidden._id.toHexString() }).expect(404);
  });

  it("keeps the booked price when the package changes later", async () => {
    const { body } = await book().expect(201);
    await packages.updateOne({ _id: feast._id }, { $set: { pricePerPerson: 900, menu: [] } });
    const res = await request(app).get(`/api/bookings/${body.data._id}`).set("Authorization", customer).expect(200);
    expect(res.body.data.package.pricePerPerson).toBe(500);
    expect(res.body.data.package.menu).toHaveLength(1);
    expect(res.body.data.totalAmount).toBe(50_000);
    await packages.updateOne({ _id: feast._id }, { $set: { pricePerPerson: 500, menu: feast.menu } });
  });
});

describe("a customer's own bookings", () => {
  it("hides them from other customers", async () => {
    const { body } = await book().expect(201);
    await request(app).get(`/api/bookings/${body.data._id}`).set("Authorization", stranger).expect(404);
    await request(app).post(`/api/bookings/${body.data._id}/cancel`).set("Authorization", stranger).expect(404);
    const list = await request(app).get("/api/bookings").set("Authorization", stranger).expect(200);
    expect(list.body.meta.total).toBe(0);
  });

  it("cancels only while pending, and only once", async () => {
    const { body } = await book().expect(201);
    const cancel = () =>
      request(app).post(`/api/bookings/${body.data._id}/cancel`).set("Authorization", customer);
    const results = await Promise.all([cancel(), cancel()]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);

    const confirmed = await book().expect(201);
    await bookings.updateOne({ _id: new ObjectId(confirmed.body.data._id) }, { $set: { status: "confirmed" } });
    await request(app).post(`/api/bookings/${confirmed.body.data._id}/cancel`).set("Authorization", customer).expect(409);
  });

  it("counts them for the dashboard", async () => {
    const { body } = await request(app).get("/api/bookings/summary").set("Authorization", customer).expect(200);
    const total = await bookings.countDocuments({ customerId: ids.customer });
    expect(body.data).toMatchObject({ total, confirmed: 1, completed: 0, amountPaid: 0 });
    const none = await request(app).get("/api/bookings/summary").set("Authorization", stranger).expect(200);
    expect(none.body.data.total).toBe(0);
  });
});
