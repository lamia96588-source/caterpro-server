import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { bookings, businesses, packages, users, type BookingDoc } from "../src/db/collections.js";
import { categoryId, clearTestData, ids, makePackage, now, startTestData, tokenFor } from "./helpers.js";

let manager: string;
let rival: string;
const rivalId = new ObjectId();

const input = {
  name: "Garden Lunch",
  summary: "A light lunch for the garden",
  description: "A longer description of this lunch package.",
  categoryId: categoryId.toHexString(),
  images: ["https://example.test/a.jpg"],
  pricePerPerson: 450,
  minGuests: 20,
  menu: [
    { name: "Polao", description: "Fragrant rice", course: "Main Course" },
    { name: "Firni", description: "Rice pudding", course: "Dessert", image: "https://example.test/f.jpg" },
  ],
  extras: ["Two servers"],
  isAvailable: true,
};

const makeBooking = (changes: Partial<BookingDoc> = {}): BookingDoc => {
  const _id = new ObjectId();
  return {
    _id, code: `CP-${_id}`, customerId: ids.customer, managerId: ids.manager, packageId: new ObjectId(),
    package: { name: "Feast", image: "/images/a.webp", pricePerPerson: 500, menu: [] },
    eventType: "Wedding", eventAt: new Date(Date.now() + 5 * 86_400_000), location: "Dhanmondi, Dhaka",
    phone: "01700000000", guests: 100, instructions: "", totalAmount: 50_000, status: "pending",
    paymentStatus: "pending", history: [{ status: "pending", at: now }], createdAt: now, updatedAt: now,
    ...changes,
  };
};

const post = (path: string, auth: string, body: object = {}) =>
  request(app).post(`/api/manager${path}`).set("Authorization", auth).send(body);
const get = (path: string, auth: string) =>
  request(app).get(`/api/manager${path}`).set("Authorization", auth);

beforeAll(async () => {
  await startTestData();
  await users.insertOne({
    _id: rivalId, name: "Rival", email: "rival@example.test",
    role: "manager", status: "active", createdAt: now, updatedAt: now,
  });
  manager = await tokenFor(ids.manager);
  rival = await tokenFor(rivalId);
});
afterAll(clearTestData);

describe("manager packages", () => {
  let path: string;

  it("needs business details before the first package", async () => {
    await post("/packages", manager, input).expect(409);
    await request(app).put("/api/manager/business").set("Authorization", manager)
      .send({ name: "Test Kitchen", description: "Home food for small family events.", phone: "01700000000", address: "Dhanmondi", image: "/images/a.webp" })
      .expect(200);
    const { body } = await post("/packages", manager, input).expect(201);
    path = `/packages/${body.data._id}`;
    expect(await businesses.countDocuments({ managerId: ids.manager })).toBe(1);
  });

  it("validates menu items and refuses admin-only fields", async () => {
    const bad = await post("/packages", manager, { ...input, menu: [{ name: "", description: "x", course: "Snack" }] }).expect(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(["menu.0.name", "menu.0.description", "menu.0.course"]);
    await post("/packages", manager, { ...input, menu: [] }).expect(400);
    await post("/packages", manager, { ...input, isFeatured: true }).expect(400);
    await post("/packages", manager, { ...input, images: ["javascript:alert(1)"] }).expect(400);
    await post("/packages", manager, { ...input, categoryId: new ObjectId().toHexString() }).expect(400);
  });

  it("cannot be read, changed or deleted by another manager", async () => {
    await get(path, rival).expect(404);
    await request(app).put(`/api/manager${path}`).set("Authorization", rival).send(input).expect(404);
    await request(app).delete(`/api/manager${path}`).set("Authorization", rival).expect(404);
    await get("/packages", await tokenFor(ids.customer)).expect(403);
  });

  it("updates the menu and price, and can be taken off sale", async () => {
    await request(app).put(`/api/manager${path}`).set("Authorization", manager)
      .send({ ...input, pricePerPerson: 500, menu: input.menu.slice(0, 1) }).expect(200);
    const { body } = await get(path, manager).expect(200);
    expect(body.data).toMatchObject({ pricePerPerson: 500, bookingCount: 0 });
    expect(body.data.menu).toHaveLength(1);

    await request(app).patch(`/api/manager${path}/availability`).set("Authorization", manager).send({ isAvailable: false }).expect(200);
    await request(app).get(`/api${path}`).expect(404);
  });

  it("disappears when deleted, but its bookings stay", async () => {
    const item = makePackage();
    await packages.insertOne(item);
    const booking = makeBooking({ packageId: item._id });
    await bookings.insertOne(booking);
    await request(app).delete(`/api/manager/packages/${item._id}`).set("Authorization", manager).expect(204);
    await get(`/packages/${item._id}`, manager).expect(404);
    const { body } = await get(`/bookings/${booking._id}`, manager).expect(200);
    expect(body.data.package.name).toBe("Feast");
  });
});

describe("manager bookings", () => {
  it("moves a booking one step at a time", async () => {
    const booking = makeBooking();
    await bookings.insertOne(booking);
    const path = `/bookings/${booking._id}`;

    await post(`${path}/accept`, rival).expect(404);
    await post(`${path}/progress`, manager, { status: "completed" }).expect(409);
    await post(`${path}/accept`, manager).expect(200);
    await post(`${path}/reject`, manager, { reason: "Too late now" }).expect(409);
    await post(`${path}/progress`, manager, { status: "in_progress" }).expect(409);
    for (const status of ["preparing", "in_progress", "completed"]) {
      const { body } = await post(`${path}/progress`, manager, { status }).expect(200);
      expect(body.data.status).toBe(status);
    }
    const { body } = await get(path, manager).expect(200);
    expect(body.data.history.map((step: { status: string }) => step.status)).toEqual([
      "pending", "confirmed", "preparing", "in_progress", "completed",
    ]);
  });

  it("cannot mark a booking as paid or change its price", async () => {
    const booking = makeBooking({ status: "in_progress" });
    await bookings.insertOne(booking);
    const path = `/bookings/${booking._id}/progress`;
    await post(path, manager, { status: "paid" }).expect(400);
    await post(path, manager, { status: "completed", paymentStatus: "paid" }).expect(400);
    await post(path, manager, { status: "completed", totalAmount: 1 }).expect(400);
  });

  it("needs a reason to reject and does not accept past events", async () => {
    const past = makeBooking({ eventAt: new Date(Date.now() - 86_400_000) });
    await bookings.insertOne(past);
    await post(`/bookings/${past._id}/accept`, manager).expect(409);
    await post(`/bookings/${past._id}/reject`, manager, {}).expect(400);
    const { body } = await post(`/bookings/${past._id}/reject`, manager, { reason: "The date has passed" }).expect(200);
    expect(body.data.rejectionReason).toBe("The date has passed");
  });

  it("warns about other events on the same day", async () => {
    const eventAt = new Date("2027-05-01T05:00:00+06:00");
    const booking = makeBooking({ eventAt });
    await bookings.insertMany([
      booking,
      makeBooking({ status: "confirmed", eventAt: new Date("2027-05-01T23:30:00+06:00") }),
      makeBooking({ status: "confirmed", eventAt: new Date("2027-04-30T23:30:00+06:00") }),
      makeBooking({ status: "cancelled", eventAt }),
    ]);
    const { body } = await get(`/bookings/${booking._id}`, manager).expect(200);
    expect(body.data.sameDayEvents).toBe(1);
  });

  it("summarises only the manager's own bookings", async () => {
    await bookings.deleteMany({});
    await bookings.insertMany([
      makeBooking(),
      makeBooking({ status: "preparing" }),
      makeBooking({ status: "completed" }),
      makeBooking({ status: "completed", paymentStatus: "paid" }),
      makeBooking({ managerId: rivalId }),
    ]);
    const { body } = await get("/summary", manager).expect(200);
    expect(body.data).toMatchObject({
      total: 4, pending: 1, confirmed: 1, completed: 2, awaitingPayment: 1, awaitingAmount: 50_000, revenue: 0,
    });
    const unpaid = await get("/bookings?group=unpaid", manager).expect(200);
    expect(unpaid.body.meta.total).toBe(1);
  });
});
