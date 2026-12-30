import { Router } from "express";
import { z } from "zod";
import { currentUser, requireRole, requireUser } from "../../access/guards.js";
import { payments } from "../../db/collections.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinCustomer } from "../bookings/queries.js";
import { confirmPayment } from "./checkout.js";

export const paymentRoutes = Router();

paymentRoutes.use(requireUser, requireRole("customer", "manager"));

/** Payment history. People see only payments of their own bookings. */
paymentRoutes.get("/", async (req, res) => {
  const { _id, role } = currentUser(req);
  res.json(
    await findPage(payments, {
      match: role === "manager" ? { managerId: _id } : { customerId: _id },
      sort: { createdAt: -1, _id: 1 },
      stages: [...joinCustomer, { $unset: ["customerId", "managerId", "stripeSessionId", "stripePaymentIntentId"] }],
      ...pageQuery.parse(req.query),
    }),
  );
});

/** Called when the customer comes back from Stripe. Asks Stripe, and does not trust the URL. */
paymentRoutes.post("/confirm", requireRole("customer"), async (req, res) => {
  const { sessionId } = z.strictObject({ sessionId: z.string().max(200) }).parse(req.body);
  res.json({ data: await confirmPayment(sessionId, currentUser(req)._id) });
});
