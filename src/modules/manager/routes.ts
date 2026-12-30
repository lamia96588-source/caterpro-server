import { Router } from "express";
import { z } from "zod";
import { currentUser, requireRole, requireUser } from "../../access/guards.js";
import { countIf, sumIf } from "../../db/aggregation.js";
import { bookings, businesses, packages, payments } from "../../db/collections.js";
import { ACTIVE } from "../bookings/queries.js";
import { managerBookingRoutes } from "./booking-routes.js";
import { managerPackageRoutes } from "./package-routes.js";

export const managerRoutes = Router();

managerRoutes.use(requireUser, requireRole("manager"));
managerRoutes.use("/packages", managerPackageRoutes);
managerRoutes.use("/bookings", managerBookingRoutes);

const isAwaitingPayment = {
  $and: [{ $eq: ["$status", "completed"] }, { $ne: ["$paymentStatus", "paid"] }],
};

managerRoutes.get("/summary", async (req, res) => {
  const managerId = currentUser(req)._id;

  const [packageCount, [counts], [money]] = await Promise.all([
    packages.countDocuments({ managerId, archivedAt: null }),
    bookings
      .aggregate([
        { $match: { managerId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            pending: countIf({ $eq: ["$status", "pending"] }),
            confirmed: countIf({ $in: ["$status", ACTIVE] }),
            completed: countIf({ $eq: ["$status", "completed"] }),
            awaitingPayment: countIf(isAwaitingPayment),
            awaitingAmount: sumIf(isAwaitingPayment, "$totalAmount"),
          },
        },
        { $unset: "_id" },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { managerId, status: "paid" } },
        { $group: { _id: null, revenue: { $sum: "$amount" }, transactions: { $sum: 1 } } },
        { $unset: "_id" },
      ])
      .toArray(),
  ]);

  res.json({
    data: {
      packages: packageCount,
      total: 0,
      pending: 0,
      confirmed: 0,
      completed: 0,
      awaitingPayment: 0,
      awaitingAmount: 0,
      revenue: 0,
      transactions: 0,
      ...counts,
      ...money,
    },
  });
});

const businessInput = z.strictObject({
  name: z.string().trim().min(3, "Use at least 3 characters.").max(80),
  description: z.string().trim().min(20, "Use at least 20 characters.").max(400),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{7,18}$/, "Enter a valid phone number."),
  address: z.string().trim().min(5, "Enter the business address.").max(160),
  image: z
    .string()
    .trim()
    .max(500)
    .regex(/^(https:\/\/|\/images\/)\S+$/, "Use an image link that starts with https://"),
});

managerRoutes.put("/business", async (req, res) => {
  const data = businessInput.parse(req.body);
  await businesses.updateOne(
    { managerId: currentUser(req)._id },
    { $set: data },
    { upsert: true },
  );
  res.json({ data });
});
