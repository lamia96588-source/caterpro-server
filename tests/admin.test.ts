import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { bookings, businesses, contactMessages, packages, payments, users, type PaymentDoc, type Role } from "../src/db/collections.js";
import { categoryId, clearTestData, ids, makeBooking, makePackage, now, startTestData, tokenFor } from "./helpers.js";

let admin: string;
const feast = makePackage();
const lunch = makePackage({ name: "Office (Lunch)", isHidden: true });
const unpaid = makeBooking({ packageId: feast._id, status: "completed" });
const paid = makeBooking({ packageId: feast._id, status: "completed", paymentStatus: "paid" });
const waiting = makeBooking({ packageId: lunch._id, eventAt: new Date("2027-03-05T18:30:00Z") }); // 6 March in Dhaka
const cancelled = makeBooking({ packageId: lunch._id, status: "cancelled" });

const makePayment = (changes: Partial<PaymentDoc>): PaymentDoc => {
  const _id = new ObjectId();
  return {
    _id, transactionId: `T-${_id}`, bookingId: paid._id, bookingCode: paid.code, packageName: "Feast",
    customerId: ids.customer, managerId: ids.manager, amount: 50_000, method: "card", status: "paid",
    createdAt: now, paidAt: now, ...changes,
  };
};
const makeUser = async (name: string, role: Role = "customer") => {
  const _id = new ObjectId();
  await users.insertOne({ _id, name, email: `${name}@example.test`, role, status: "active", createdAt: now, updatedAt: now });
  return _id;
};

const call = (method: "get" | "post" | "put" | "patch" | "delete", path: string, auth = admin) =>
  request(app)[method](`/api/admin${path}`).set("Authorization", auth);

beforeAll(async () => {
  await startTestData();
  admin = await tokenFor(ids.admin);
  for (const booking of [unpaid, paid, waiting, cancelled]) {
    booking.customerId = ids.customer;
    booking.managerId = ids.manager;
  }
  feast.managerId = lunch.managerId = ids.manager;
  await businesses.insertOne({
    _id: new ObjectId(), managerId: ids.manager, name: "Test Kitchen", description: "Good food",
    phone: "01700000000", address: "Dhaka", image: "/images/k.webp",
  });
  await packages.insertMany([feast, lunch]);
  await bookings.insertMany([unpaid, paid, waiting, cancelled]);
  await payments.insertMany([
    makePayment({}),
    makePayment({ status: "failed", paidAt: null }),
    makePayment({ status: "refunded", amount: 900 }),
    makePayment({ bookingId: new ObjectId(), amount: 700, paidAt: new Date(now.getTime() - 800 * 86_400_000) }), // too old for the chart
  ]);
});
afterAll(clearTestData);

it("refuses everyone who is not an admin", async () => {
  for (const role of ["customer", "manager"] as const) {
    const auth = await tokenFor(ids[role]);
    for (const path of ["/summary", "/users", "/packages", "/bookings", "/transactions", "/messages"]) {
      await call("get", path, auth).expect(403);
    }
    await call("patch", `/users/${ids[role]}/role`, auth).send({ role: "admin" }).expect(403);
  }
  await request(app).get("/api/admin/summary").expect(401);
});

it("calculates the platform summary", async () => {
  const { body } = await call("get", "/summary").expect(200);
  expect(body.data.totals).toEqual({
    customers: 1, managers: 1, packages: 2, bookings: 4, active: 0, completed: 2,
    awaitingPayment: 1, awaitingAmount: 50_000, revenue: 50_700, transactions: 2,
  });
  expect(body.data.monthlyRevenue).toHaveLength(12);
  expect(body.data.monthlyRevenue.at(-1).revenue).toBe(50_000);
  expect(body.data.monthlyRevenue.slice(0, -1).every((m: { revenue: number }) => m.revenue === 0)).toBe(true);
  expect(body.data.bookingStatuses).toContainEqual({ status: "completed", bookings: 2 });
  expect(body.data.popularPackages.map((p: { bookings: number }) => p.bookings)).toEqual([2, 1]);
  expect(body.data.bookingsByManager).toEqual([
    { _id: ids.manager.toHexString(), bookings: 4, name: "Test Kitchen" },
  ]);
});

describe("accounts", () => {
  it("lists, searches and shows accounts without private fields", async () => {
    const list = await call("get", "/users?role=manager&search=TEST MAN").expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ packageCount: 2, bookingCount: 4, business: { name: "Test Kitchen" } });
    expect((await call("get", "/users?search=.*")).body.data).toHaveLength(0);

    const { body } = await call("get", `/users/${ids.customer}`).expect(200);
    expect(body.data).toMatchObject({ bookingCount: 4, completed: 2, paidAmount: 50_000, awaitingAmount: 50_000 });
    await call("get", `/users/${new ObjectId()}`).expect(404);
  });

  it("promotes customers only, and not while they have open bookings", async () => {
    await call("patch", `/users/${ids.customer}/role`).send({ role: "manager" }).expect(409);
    const id = await makeUser("nadia");
    await call("post", "/users/managers").send({ email: "nobody@example.test" }).expect(404);
    await call("post", "/users/managers").send({ email: " NADIA@example.test " }).expect(200);
    expect((await users.findOne({ _id: id }))!.role).toBe("manager");
    await call("patch", `/users/${id}/role`).send({ role: "admin" }).expect(409);
    await call("patch", `/users/${id}/role`).send({ role: "customer" }).expect(400);
  });

  it("deactivates a manager: access, sessions and public packages end", async () => {
    const auth = await tokenFor(ids.manager);
    const publicList = () => request(app).get("/api/packages").then(({ body }) => body.meta.total);
    await db.collection("session").insertOne({ userId: ids.manager });
    expect(await publicList()).toBe(1);

    await call("patch", `/users/${ids.manager}/status`).send({ status: "inactive" }).expect(200);
    await request(app).get("/api/manager/summary").set("Authorization", auth).expect(403);
    expect(await publicList()).toBe(0);
    await request(app).get(`/api/packages/${feast._id}`).expect(404);
    expect(await db.collection("session").countDocuments()).toBe(0);

    await call("patch", `/users/${ids.manager}/status`).send({ status: "active" }).expect(200);
    await request(app).get("/api/manager/summary").set("Authorization", auth).expect(200);
    expect(await publicList()).toBe(1);
    await call("patch", `/users/${ids.admin}/status`).send({ status: "inactive" }).expect(404);
  });
});

describe("packages and categories", () => {
  it("filters, hides, features, edits and removes any package", async () => {
    const names = async (query: string) =>
      (await call("get", `/packages?${query}`)).body.data.map((p: { name: string }) => p.name);
    expect(await names("visibility=hidden")).toEqual(["Office (Lunch)"]);
    expect(await names("visibility=public")).toEqual(["Test Feast"]);
    expect(await names("search=(lunch)")).toEqual(["Office (Lunch)"]);
    expect(await names(`manager=${new ObjectId()}`)).toEqual([]);
    expect(await names("visibility=constructor")).toHaveLength(2);

    await call("patch", `/packages/${lunch._id}/visibility`).send({ isHidden: false }).expect(200);
    await call("patch", `/packages/${lunch._id}/featured`).send({ isFeatured: true }).expect(200);
    await call("patch", `/packages/${lunch._id}/featured`).send({ managerId: "x" }).expect(400);
    await request(app).get(`/api/packages/${lunch._id}`).expect(200);

    const { body } = await call("get", `/packages/${lunch._id}`).expect(200);
    const edit = {
      name: "Office Lunch", summary: "A lunch for offices", description: "A longer text about the lunch.",
      categoryId: categoryId.toHexString(), images: ["/images/a.webp"], pricePerPerson: 300, minGuests: 10,
      menu: [{ name: "Rice", description: "Plain rice", course: "Main Course" }], extras: [], isAvailable: true,
    };
    expect(body.data.business.name).toBe("Test Kitchen");
    await call("put", `/packages/${lunch._id}`).send(edit).expect(200);
    const saved = (await packages.findOne({ _id: lunch._id }))!;
    expect(saved).toMatchObject({ name: "Office Lunch", managerId: ids.manager, isFeatured: true });

    await call("delete", `/packages/${lunch._id}`).expect(204);
    await call("get", `/packages/${lunch._id}`).expect(404);
    await call("get", `/bookings/${waiting._id}`).expect(200);
  });

  it("protects a category that packages use", async () => {
    await call("delete", `/categories/${categoryId}`).expect(409);
    const input = { name: "Picnic", description: "Food for a picnic", image: "/images/p.webp" };
    const { body } = await call("post", "/categories").send(input).expect(201);
    await call("post", "/categories").send(input).expect(409);
    await call("patch", `/categories/${body.data._id}`).send({ name: "Picnics" }).expect(200);
    await call("delete", `/categories/${body.data._id}`).expect(204);
  });
});

describe("bookings and transactions", () => {
  it("filters bookings", async () => {
    const total = async (query: string) => (await call("get", `/bookings?${query}`)).body.meta.total;
    expect(await total("")).toBe(4);
    expect(await total("search=test cust")).toBe(4);
    expect(await total("search=nobody")).toBe(0);
    expect(await total("date=2027-03-06")).toBe(1);
    expect(await total("date=2027-03-05")).toBe(0);
    expect(await total("payment=paid")).toBe(1);
    expect(await total("group=unpaid")).toBe(1);
    expect(await total("group=unpaid&payment=paid")).toBe(0);
    expect(await total(`manager=${ids.manager}&group=cancelled`)).toBe(1);
    expect(await total("manager=bad&date=bad&payment=bad")).toBe(4);
    expect((await call("get", "/bookings/managers")).body.data).toHaveLength(1);
  });

  it("cancels open bookings with a reason, never completed ones", async () => {
    await call("post", `/bookings/${waiting._id}/cancel`).send({ reason: "" }).expect(400);
    const { body } = await call("post", `/bookings/${waiting._id}/cancel`).send({ reason: "Fake address" }).expect(200);
    expect(body.data).toMatchObject({ status: "cancelled", cancellationReason: "Fake address" });
    await call("post", `/bookings/${unpaid._id}/cancel`).send({ reason: "Too late" }).expect(409);
  });

  it("lists transactions by status and shows one", async () => {
    const { body } = await call("get", "/transactions?group=refunded").expect(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ amount: 900, customer: { name: "Test customer" }, business: { name: "Test Kitchen" } });
    await call("get", `/transactions/${body.data[0]._id}`).expect(200);
    await call("get", `/transactions/${new ObjectId()}`).expect(404);
    expect((await call("get", `/transactions?search=${paid.code}`)).body.meta.total).toBe(4);
  });

  it("marks a message as handled", async () => {
    const _id = new ObjectId();
    await contactMessages.insertOne({ _id, name: "A", email: "a@example.test", topic: "booking", message: "Help", isHandled: false, createdAt: now });
    expect((await call("get", "/messages")).body.meta.total).toBe(1);
    await call("patch", `/messages/${_id}`).send({ isHandled: true }).expect(200);
    expect((await call("get", "/messages")).body.meta.total).toBe(0);
    expect((await call("get", "/messages?group=handled")).body.meta.total).toBe(1);
  });
});
