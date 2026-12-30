import { ObjectId } from "mongodb";
import Stripe from "stripe";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingDoc } from "../src/db/collections.js";

/** Stands in for Stripe. Sessions live here, and the test decides what happens to them. */
const stripe = vi.hoisted(() => {
  const sessions = new Map<string, Record<string, unknown>>();
  const byKey = new Map<string, string>();
  const requests: URLSearchParams[] = [];
  const realFetch = globalThis.fetch;

  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== "api.stripe.com") return realFetch(input, init);

    if (init?.method === "POST") {
      const form = new URLSearchParams(String(init.body));
      const key = new Headers(init.headers).get("idempotency-key")!;
      let id = byKey.get(key);
      if (!id) {
        id = `cs_test_${sessions.size + 1}`;
        byKey.set(key, id);
        requests.push(form);
        sessions.set(id, {
          id,
          object: "checkout.session",
          url: `https://checkout.stripe.com/c/pay/${id}`,
          status: "open",
          payment_status: "unpaid",
          currency: form.get("line_items[0][price_data][currency]"),
          amount_total: Number(form.get("line_items[0][price_data][unit_amount]")),
          client_reference_id: form.get("client_reference_id"),
          payment_intent: null,
        });
      }
      return Response.json(sessions.get(id));
    }
    const session = sessions.get(url.pathname.split("/").pop()!);
    return session
      ? Response.json(session)
      : Response.json({ error: { type: "invalid_request_error", message: "No such session" } }, { status: 404 });
  };
  return { sessions, requests };
});

const { app } = await import("../src/app.js");
const { bookings, notifications, payments, users } = await import("../src/db/collections.js");
const { clearTestData, ids, makeBooking, now, startTestData, tokenFor } = await import("./helpers.js");

let customer: string;
let stranger: string;
let booking: BookingDoc;

const pay = (id: ObjectId, auth = customer) =>
  request(app).post(`/api/bookings/${id}/pay`).set("Authorization", auth);
const confirm = (sessionId: string, auth = customer) =>
  request(app).post("/api/payments/confirm").set("Authorization", auth).send({ sessionId });
const sessionOf = (url: string) => url.split("/").pop()!;
const markPaid = (id: string, intent = `pi_${id}`) =>
  Object.assign(stripe.sessions.get(id)!, {
    status: "complete",
    payment_status: "paid",
    payment_intent: {
      id: intent,
      object: "payment_intent",
      payment_method: { type: "card", card: { brand: "visa", last4: "4242" } },
    },
  });

const webhook = (type: string, object: object, secret = "whsec_fake") => {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  return request(app)
    .post("/api/payments/webhook")
    .set("Content-Type", "application/json")
    .set("Stripe-Signature", signature)
    .send(payload);
};

beforeAll(async () => {
  await startTestData();
  const strangerId = new ObjectId();
  await users.insertOne({
    _id: strangerId, name: "Stranger", email: "stranger@example.test",
    role: "customer", status: "active", createdAt: now, updatedAt: now,
  });
  customer = await tokenFor(ids.customer);
  stranger = await tokenFor(strangerId);
});
beforeEach(async () => {
  booking = makeBooking({ status: "completed" });
  await bookings.insertOne(booking);
});
afterAll(clearTestData);

describe("starting a payment", () => {
  it("sends the stored total to Stripe, in poisha", async () => {
    const { body } = await pay(booking._id).send({ amount: 1, totalAmount: 1 }).expect(200);
    expect(body.data.url).toContain("https://checkout.stripe.com/");
    const sent = stripe.requests.at(-1)!;
    expect(sent.get("line_items[0][price_data][unit_amount]")).toBe("5000000");
    expect(sent.get("line_items[0][price_data][currency]")).toBe("bdt");
  });

  it("is refused before the event is completed", async () => {
    for (const status of ["pending", "confirmed", "preparing", "in_progress", "rejected", "cancelled"] as const) {
      const early = makeBooking({ status });
      await bookings.insertOne(early);
      await pay(early._id).expect(409);
    }
  });

  it("is only for the customer of the booking", async () => {
    await pay(booking._id, stranger).expect(404);
    await pay(booking._id, await tokenFor(ids.manager)).expect(403);
    await request(app).post(`/api/bookings/${booking._id}/pay`).expect(401);
  });

  it("gives the same payment page to repeated and simultaneous clicks", async () => {
    const answers = await Promise.all([pay(booking._id), pay(booking._id), pay(booking._id)]);
    const again = await pay(booking._id).expect(200);
    expect(new Set([...answers, again].map((res) => res.body.data.url)).size).toBe(1);
    expect(await payments.countDocuments({ bookingId: booking._id })).toBe(1);
  });

  it("opens a new payment after the old page has expired", async () => {
    const first = sessionOf((await pay(booking._id)).body.data.url);
    Object.assign(stripe.sessions.get(first)!, { status: "expired", url: null });
    const second = sessionOf((await pay(booking._id).expect(200)).body.data.url);
    expect(second).not.toBe(first);
    const all = await payments.find({ bookingId: booking._id }).sort({ createdAt: 1 }).toArray();
    expect(all.map(({ status }) => status)).toEqual(["failed", "pending"]);
  });
});

describe("confirming a payment", () => {
  it("changes nothing while Stripe says it is unpaid", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    const { body } = await confirm(id).expect(200);
    expect(body.data.status).toBe("pending");
    expect((await bookings.findOne({ _id: booking._id }))?.paymentStatus).toBe("pending");
  });

  it("saves one payment when the return page and the webhook arrive together", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    markPaid(id);
    const [back, hook] = await Promise.all([
      confirm(id),
      webhook("checkout.session.completed", { id }),
      webhook("checkout.session.completed", { id }),
    ]);
    expect([back.status, hook.status]).toEqual([200, 200]);
    expect(back.body.data).toMatchObject({ status: "paid", amount: 50_000, method: "Visa ending 4242" });
    expect((await bookings.findOne({ _id: booking._id }))?.paymentStatus).toBe("paid");
    // One for the customer and one for the manager
    expect(await notifications.countDocuments({ bookingId: booking._id, title: "Payment received" })).toBe(2);
    await pay(booking._id).expect(409);
  });

  it("refuses a session with another amount", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    Object.assign(markPaid(id), { amount_total: 100 });
    await confirm(id).expect(500);
    expect((await payments.findOne({ bookingId: booking._id }))?.status).toBe("pending");
  });

  it("does not show a payment to another customer", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    await confirm(id, stranger).expect(404);
    await confirm("cs_test_unknown").expect(404);
  });

  it("is refused by the database when a second payment succeeds", async () => {
    const paid = {
      transactionId: "A", bookingId: booking._id, bookingCode: booking.code, packageName: "Feast",
      customerId: ids.customer, managerId: ids.manager, amount: 1, method: null,
      status: "paid" as const, createdAt: now, paidAt: now,
    };
    await payments.insertOne({ ...paid, _id: new ObjectId() });
    await expect(payments.insertOne({ ...paid, _id: new ObjectId(), transactionId: "B" })).rejects.toThrow(/E11000/);
  });
});

describe("the webhook", () => {
  it("refuses calls that Stripe did not sign", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    markPaid(id);
    await webhook("checkout.session.completed", { id }, "whsec_wrong").expect(400);
    await request(app).post("/api/payments/webhook").send({ type: "checkout.session.completed" }).expect(400);
    expect((await payments.findOne({ bookingId: booking._id }))?.status).toBe("pending");
  });

  it("records a full refund, and an old success event does not undo it", async () => {
    const id = sessionOf((await pay(booking._id)).body.data.url);
    markPaid(id, "pi_refund");
    await webhook("checkout.session.completed", { id }).expect(200);
    await webhook("charge.refunded", { payment_intent: "pi_refund", refunded: false }).expect(200);
    expect((await payments.findOne({ bookingId: booking._id }))?.status).toBe("paid");
    await webhook("charge.refunded", { payment_intent: "pi_refund", refunded: true }).expect(200);
    await webhook("checkout.session.completed", { id }).expect(200);
    expect((await payments.findOne({ bookingId: booking._id }))?.status).toBe("refunded");
    expect((await bookings.findOne({ _id: booking._id }))?.paymentStatus).toBe("refunded");
    await pay(booking._id).expect(409);
  });

  it("ignores payments of other products in the same Stripe account", async () => {
    stripe.sessions.set("cs_other", { id: "cs_other", object: "checkout.session", payment_status: "paid", client_reference_id: null });
    await webhook("checkout.session.completed", { id: "cs_other" }).expect(200);
    await webhook("charge.refunded", { payment_intent: "pi_other", refunded: true }).expect(200);
  });
});
