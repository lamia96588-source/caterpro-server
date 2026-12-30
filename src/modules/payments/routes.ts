import { Router } from "express";
import { currentUser, requireRole, requireUser } from "../../access/guards.js";
import { payments } from "../../db/collections.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinCustomer } from "../bookings/queries.js";

export const paymentRoutes = Router();

paymentRoutes.use(requireUser, requireRole("customer", "manager"));

/** Payment history. People see only payments of their own bookings. */
paymentRoutes.get("/", async (req, res) => {
  const { _id, role } = currentUser(req);
  res.json(
    await findPage(payments, {
      match: role === "manager" ? { managerId: _id } : { customerId: _id },
      sort: { createdAt: -1, _id: 1 },
      stages: [...joinCustomer, { $unset: ["customerId", "managerId"] }],
      ...pageQuery.parse(req.query),
    }),
  );
});
