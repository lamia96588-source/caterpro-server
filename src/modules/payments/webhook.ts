import type { RequestHandler } from "express";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { badRequest, unavailable } from "../../http/errors.js";
import { applyRefund, applySessionById, getStripe } from "./checkout.js";

/** Stripe calls this, so a payment is saved even if the customer closes the page. */
export const stripeWebhook: RequestHandler = async (req, res) => {
  if (!env.STRIPE_WEBHOOK_SECRET) throw unavailable("The payment webhook is not set up yet.");

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"] ?? "",
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw badRequest("The signature is not valid.");
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    await applySessionById(event.data.object.id);
  }
  if (event.type === "charge.refunded" && event.data.object.refunded) {
    const intent = event.data.object.payment_intent;
    if (intent) await applyRefund(typeof intent === "string" ? intent : intent.id);
  }
  res.json({ received: true });
};
