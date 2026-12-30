import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { bookings, packages, users, type BookingDoc } from "../src/db/collections.js";
import { clearTestData, ids, makeBooking, makePackage, now, startTestData, tokenFor } from "./helpers.js";

let customer: string;
let manager: string;
let admin: string;
let stranger: string;

const call = (method: "get" | "post", path: string, auth: string) =>
  request(app)[method](path).set("Authorization", auth);
const review = (id: ObjectId, body: object, auth = customer) =>
  call("post", `/api/bookings/${id}/review`, auth).send(body);
const titles = async (auth: string, booking: BookingDoc) => {
  const { body } = await call("get", "/api/notifications?limit=24", auth).expect(200);
  return body.data
    .filter((item: { bookingId: string }) => item.bookingId === booking._id.toHexString())
    .map((item: { title: string }) => item.title)
    .reverse();
};

beforeAll(async () => {
  await startTestData();
  const strangerId = new ObjectId();
  await users.insertOne({
    _id: strangerId, name: "Stranger", email: "stranger@example.test",
    role: "customer", status: "active", createdAt: now, updatedAt: now,
  });
  customer = await tokenFor(ids.customer);
  manager = await tokenFor(ids.manager);
  admin = await tokenFor(ids.admin);
  stranger = await tokenFor(strangerId);
});
afterAll(clearTestData);

describe("reviews", () => {
  const good = { rating: 5, comment: "Everything was hot and on time." };

  it("needs a completed booking of this customer, and only one is saved", async () => {
    const early = makeBooking({ status: "in_progress" });
    const done = makeBooking({ status: "completed" });
    await bookings.insertMany([early, done]);

    await review(early._id, good).expect(409);
    await review(done._id, good, stranger).expect(404);
    await review(done._id, good, manager).expect(403);
    const results = await Promise.all([review(done._id, good), review(done._id, good)]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);

    const { body } = await call("get", `/api/bookings/${done._id}`, customer).expect(200);
    expect(body.data.review).toMatchObject(good);
    expect(await titles(manager, done)).toEqual(["New 5-star review"]);
  });

  it("explains invalid input", async () => {
    const done = makeBooking({ status: "completed" });
    await bookings.insertOne(done);
    for (const [body, field] of [
      [{ ...good, rating: 0 }, "rating"],
      [{ ...good, rating: 4.5 }, "rating"],
      [{ comment: good.comment }, "rating"],
      [{ ...good, comment: "short" }, "comment"],
    ] as const) {
      const res = await review(done._id, body).expect(400);
      expect(res.body.error.fields).toHaveProperty(field);
    }
  });

  it("shows the average and only the first name in public", async () => {
    const item = makePackage();
    await packages.insertOne(item);
    const done = [1, 2].map(() => makeBooking({ status: "completed", packageId: item._id }));
    await bookings.insertMany(done);
    await review(done[0]!._id, good).expect(201);
    await review(done[1]!._id, { rating: 2, comment: "The food arrived late." }).expect(201);

    const { body } = await request(app).get(`/api/packages/${item._id}/reviews`).expect(200);
    expect(body.meta).toMatchObject({ total: 2, average: 3.5 });
    expect(Object.keys(body.data[0]).sort()).toEqual(["_id", "comment", "createdAt", "customerName", "rating"]);
    expect(body.data[0].customerName).toBe("Test");

    const home = await request(app).get("/api/reviews").expect(200);
    expect(home.body.data.every((row: { rating: number }) => row.rating >= 4)).toBe(true);
    expect(home.body.data[0].packageName).toBe("Feast");
  });
});

describe("notifications", () => {
  it("tells the customer about every step of the booking", async () => {
    const booking = makeBooking();
    await bookings.insertOne(booking);
    const path = `/api/manager/bookings/${booking._id}`;
    await call("post", `${path}/accept`, manager).expect(200);
    for (const status of ["preparing", "in_progress", "completed"]) {
      await call("post", `${path}/progress`, manager).send({ status }).expect(200);
    }
    expect(await titles(customer, booking)).toEqual([
      "Your booking is confirmed",
      "Your caterer has started preparing",
      "Your event is being served",
      "Your event is complete",
    ]);
    expect(await titles(stranger, booking)).toEqual([]);
  });

  it("gives the reason of a rejection, and tells both sides when the admin cancels", async () => {
    const [rejected, cancelled, own] = [makeBooking(), makeBooking(), makeBooking()];
    await bookings.insertMany([rejected, cancelled, own]);
    await call("post", `/api/manager/bookings/${rejected._id}/reject`, manager).send({ reason: "Fully booked" }).expect(200);
    await call("post", `/api/admin/bookings/${cancelled._id}/cancel`, admin).send({ reason: "Fake address" }).expect(200);
    await call("post", `/api/bookings/${own._id}/cancel`, customer).expect(200);

    const { body } = await call("get", "/api/notifications?limit=24", customer);
    expect(body.data.find((item: { bookingId: string }) => item.bookingId === rejected._id.toHexString()).text).toContain("Fully booked");
    expect(await titles(customer, cancelled)).toEqual(["Your booking was cancelled by CaterPro"]);
    expect(await titles(manager, cancelled)).toEqual(["A booking was cancelled by CaterPro"]);
    expect(await titles(customer, own)).toEqual([]);
    expect(await titles(manager, own)).toEqual(["A customer cancelled a request"]);
  });

  it("counts unread ones and marks only this person's as read", async () => {
    const before = await call("get", "/api/notifications/unread", customer).expect(200);
    expect(before.body.data.count).toBeGreaterThan(0);
    expect(before.body.data.latest.title).toBeTruthy();
    await call("post", "/api/notifications/read", customer).expect(200);
    const after = await call("get", "/api/notifications/unread", customer).expect(200);
    expect(after.body.data).toEqual({ count: 0, latest: null });
    const other = await call("get", "/api/notifications/unread", manager).expect(200);
    expect(other.body.data.count).toBeGreaterThan(0);
    await request(app).get("/api/notifications").expect(401);
  });
});
