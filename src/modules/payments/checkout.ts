import { randomBytes } from "node:crypto";
import { ObjectId, type Filter } from "mongodb";
import Stripe from "stripe";
import { env } from "../../config/env.js";
import {
  bookings,
  payments,
  type BookingDoc,
  type PaymentDoc,
  type UserDoc,
} from "../../db/collections.js";
import { conflict, HttpError, isDuplicate, notFound, unavailable } from "../../http/errors.js";
import { notifyPayment } from "../notifications/booking-news.js";

export function getStripe() {
  if (!env.STRIPE_SECRET_KEY) throw unavailable("Online payment is not set up yet.");
  return new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() });
}

const UNPAID = { $in: ["pending", "failed"] as PaymentDoc["status"][] };
const toMinorUnits = (amount: number) => Math.round(amount * 100);

async function callStripe<T>(send: () => Promise<T>) {
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeError)) throw error;
    console.error("Stripe refused a request", error.type, error.code, error.message);
    throw new HttpError(502, "payment_failed", "The payment service did not answer. Please try again.");
  }
}

/** A booking has at most one open payment. Two clicks at once get the same one. */
async function openPayment(booking: BookingDoc): Promise<PaymentDoc> {
  const open = { bookingId: booking._id, status: "pending" as const };
  try {
    const payment = await payments.findOneAndUpdate(
      open,
      {
        $setOnInsert: {
          _id: new ObjectId(),
          transactionId: `TXN-${randomBytes(6).toString("hex").toUpperCase()}`,
          bookingCode: booking.code,
          packageName: booking.package.name,
          customerId: booking.customerId,
          managerId: booking.managerId,
          amount: booking.totalAmount,
          method: null,
          createdAt: new Date(),
          paidAt: null,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    return payment!;
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    return (await payments.findOne(open))!;
  }
}

async function createSession(payment: PaymentDoc, booking: BookingDoc, customer: UserDoc) {
  const bookingUrl = `${env.CLIENT_URL}/dashboard/customer/bookings/${booking._id}`;
  const metadata = { transactionId: payment.transactionId, bookingCode: booking.code };

  const session = await callStripe(() =>
    getStripe().checkout.sessions.create(
      {
        mode: "payment",
        allowed_payment_method_types: ["card"],
        client_reference_id: payment._id.toHexString(),
        customer_email: customer.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "bdt",
              unit_amount: toMinorUnits(payment.amount),
              product_data: {
                name: `${booking.package.name} for ${booking.guests} guests`,
                description: `Booking ${booking.code}`,
              },
            },
          },
        ],
        metadata,
        payment_intent_data: { metadata },
        success_url: `${env.CLIENT_URL}/dashboard/customer/payments/complete?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${bookingUrl}?payment=stopped`,
      },
      // The same payment always gets the same session, also when two requests race
      { idempotencyKey: `checkout-${payment._id}` },
    ),
  );
  await payments.updateOne({ _id: payment._id }, { $set: { stripeSessionId: session.id } });
  return session;
}

const loadSession = (id: string) =>
  callStripe(() =>
    getStripe().checkout.sessions.retrieve(id, { expand: ["payment_intent.payment_method"] }),
  );

/** Returns the address of the Stripe page where this booking is paid. */
export async function startPayment(ownBooking: Filter<BookingDoc>, customer: UserDoc) {
  const booking = await bookings.findOne(ownBooking);
  if (!booking) throw notFound("This booking");
  if (booking.status !== "completed") {
    throw conflict("You can pay after the event is marked as completed.");
  }

  // The second round runs only when the earlier session has expired
  for (let round = 0; round < 2; round += 1) {
    const isSettled = await payments.countDocuments({
      bookingId: booking._id,
      status: { $in: ["paid", "refunded"] },
    });
    if (isSettled) throw conflict("This booking has already been paid.");

    const payment = await openPayment(booking);
    const session = payment.stripeSessionId
      ? await loadSession(payment.stripeSessionId)
      : await createSession(payment, booking, customer);
    if (session.status === "open" && session.url) return session.url;
    await applySession(session);
  }
  throw conflict("This payment is still being processed. Please check again in a minute.");
}

function describeMethod(session: Stripe.Checkout.Session) {
  const intent = session.payment_intent;
  const method = intent && typeof intent === "object" ? intent.payment_method : null;
  const card = method && typeof method === "object" ? method.card : null;
  return card ? `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} ending ${card.last4}` : "Card";
}

/**
 * Saves what Stripe says about a session. The webhook and the customer's return
 * can both call this, at the same time or again later, with the same result.
 */
export async function applySession(session: Stripe.Checkout.Session) {
  const reference = session.client_reference_id ?? "";
  const payment = ObjectId.isValid(reference)
    ? await payments.findOne({ _id: new ObjectId(reference) })
    : null;
  if (!payment) return; // Another product in the same Stripe account
  const { _id, bookingId } = payment;

  if (session.payment_status === "paid") {
    if (session.currency !== "bdt" || session.amount_total !== toMinorUnits(payment.amount)) {
      throw new Error(`Stripe session ${session.id} has a different amount than ${payment.transactionId}`);
    }
    const intent = session.payment_intent;
    await payments.updateOne(
      { _id, status: UNPAID },
      {
        $set: {
          status: "paid",
          paidAt: new Date(),
          method: describeMethod(session),
          stripeSessionId: session.id,
          stripePaymentIntentId: typeof intent === "string" ? intent : intent?.id,
        },
      },
    );
    await bookings.updateOne(
      { _id: bookingId, paymentStatus: UNPAID },
      { $set: { paymentStatus: "paid", updatedAt: new Date() } },
    );
    await notifyPayment(payment, "paid");
  } else if (session.status === "expired") {
    await payments.updateOne({ _id, status: "pending" }, { $set: { status: "failed" } });
    await bookings.updateOne(
      { _id: bookingId, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed", updatedAt: new Date() } },
    );
  }
}

export const applySessionById = async (id: string) => applySession(await loadSession(id));

/** For full refunds, which are made in the Stripe dashboard. */
export async function applyRefund(paymentIntentId: string) {
  const payment = await payments.findOne({ stripePaymentIntentId: paymentIntentId });
  if (!payment) return;
  await payments.updateOne({ _id: payment._id }, { $set: { status: "refunded" } });
  await bookings.updateOne(
    { _id: payment.bookingId },
    { $set: { paymentStatus: "refunded", updatedAt: new Date() } },
  );
  await notifyPayment(payment, "refunded");
}

export async function confirmPayment(stripeSessionId: string, customerId: ObjectId) {
  const own = { stripeSessionId, customerId };
  if (!(await payments.countDocuments(own))) throw notFound("This payment");
  await applySessionById(stripeSessionId);
  return payments.findOne(own, {
    projection: { transactionId: 1, bookingId: 1, bookingCode: 1, packageName: 1, amount: 1, method: 1, status: 1 },
  });
}
