import { Router } from "express";
import type { Filter } from "mongodb";
import { z } from "zod";
import { db } from "../../db/client.js";
import { countIf, sumIf } from "../../db/aggregation.js";
import { bookings, packages, users, type UserDoc } from "../../db/collections.js";
import { containsText } from "../../db/filters.js";
import { conflict, notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { isAwaitingPayment } from "../bookings/queries.js";

export const adminUserRoutes = Router();

const listQuery = pageQuery.extend({
  role: z.enum(["customer", "manager"]).catch("customer"),
  search: z.string().trim().max(80).catch(""),
  status: z.enum(["active", "inactive"]).optional().catch(undefined),
});

/** Customers are counted by the bookings they made, managers by those they received. */
const countBookings = (field: "customerId" | "managerId") => [
  {
    $lookup: {
      from: "bookings",
      localField: "_id",
      foreignField: field,
      pipeline: [{ $count: "total" }],
      as: "bookings",
    },
  },
  { $set: { bookingCount: { $ifNull: [{ $first: "$bookings.total" }, 0] } } },
  { $unset: "bookings" },
];

const joinManagerDetails = [
  {
    $lookup: {
      from: "businesses",
      localField: "_id",
      foreignField: "managerId",
      pipeline: [{ $project: { _id: 0, managerId: 0 } }],
      as: "business",
    },
  },
  {
    $lookup: {
      from: "packages",
      localField: "_id",
      foreignField: "managerId",
      pipeline: [{ $match: { archivedAt: null } }, { $count: "total" }],
      as: "packages",
    },
  },
  {
    $set: {
      business: { $ifNull: [{ $first: "$business" }, null] },
      packageCount: { $ifNull: [{ $first: "$packages.total" }, 0] },
    },
  },
  { $unset: "packages" },
];

/** Better Auth keeps more on this record than the admin needs to see. */
const publicFields = {
  $project: { name: 1, email: 1, image: 1, phone: 1, address: 1, role: 1, status: 1, createdAt: 1 },
};

adminUserRoutes.get("/", async (req, res) => {
  const { role, search, status, page, limit } = listQuery.parse(req.query);
  const match: Filter<UserDoc> = { role, ...(status && { status }) };
  if (search) match.$or = [{ name: containsText(search) }, { email: containsText(search) }];

  res.json(
    await findPage(users, {
      match,
      sort: { createdAt: -1, _id: 1 },
      stages:
        role === "manager"
          ? [publicFields, ...countBookings("managerId"), ...joinManagerDetails]
          : [publicFields, ...countBookings("customerId")],
      page,
      limit,
    }),
  );
});

adminUserRoutes.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This account");
  const [user] = await users
    .aggregate([{ $match: { _id } }, publicFields, ...joinManagerDetails])
    .toArray();
  if (!user) throw notFound("This account");

  const [totals] = await bookings
    .aggregate([
      { $match: user.role === "manager" ? { managerId: _id } : { customerId: _id } },
      {
        $group: {
          _id: null,
          bookingCount: { $sum: 1 },
          completed: countIf({ $eq: ["$status", "completed"] }),
          paidAmount: sumIf({ $eq: ["$paymentStatus", "paid"] }, "$totalAmount"),
          awaitingAmount: sumIf(isAwaitingPayment, "$totalAmount"),
        },
      },
      { $unset: "_id" },
    ])
    .toArray();

  res.json({
    data: { ...user, bookingCount: 0, completed: 0, paidAmount: 0, awaitingAmount: 0, ...totals },
  });
});

const NOT_FINISHED = ["pending", "confirmed", "preparing", "in_progress"] as const;

/** The only way to become a manager or an admin. */
async function promote(filter: Filter<UserDoc>, role: "manager" | "admin") {
  const user = await users.findOne(filter);
  if (!user) throw notFound("This account");
  if (user.role !== "customer") throw conflict("Only customer accounts can get a new role.");
  if (user.status !== "active") throw conflict("Activate this account first.");

  // They would lose the customer pages they need to follow and pay for these
  const openBooking = await bookings.findOne({
    customerId: user._id,
    $or: [
      { status: { $in: [...NOT_FINISHED] } },
      { status: "completed", paymentStatus: { $nin: ["paid", "refunded"] } },
    ],
  });
  if (openBooking) throw conflict("This customer still has open or unpaid bookings.");

  const { matchedCount } = await users.updateOne(
    { _id: user._id, role: "customer" },
    { $set: { role, updatedAt: new Date() } },
  );
  if (!matchedCount) throw conflict("This account has already changed. Refresh the page.");
  return { _id: user._id, role };
}

adminUserRoutes.post("/managers", async (req, res) => {
  const { email } = z
    .strictObject({ email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")) })
    .parse(req.body);
  res.json({ data: await promote({ email }, "manager") });
});

adminUserRoutes.patch("/:id/role", async (req, res) => {
  const _id = toObjectId(req.params.id, "This account");
  const { role } = z.strictObject({ role: z.enum(["manager", "admin"]) }).parse(req.body);
  res.json({ data: await promote({ _id }, role) });
});

adminUserRoutes.patch("/:id/status", async (req, res) => {
  const _id = toObjectId(req.params.id, "This account");
  const { status } = z.strictObject({ status: z.enum(["active", "inactive"]) }).parse(req.body);

  const user = await users.findOneAndUpdate(
    { _id, role: { $ne: "admin" } }, // Admins cannot lock each other out
    { $set: { status, updatedAt: new Date() } },
  );
  if (!user) throw notFound("This account");

  const isInactive = status === "inactive";
  await Promise.all([
    packages.updateMany({ managerId: _id }, { $set: { isSuspended: isInactive } }),
    isInactive && db.collection("session").deleteMany({ userId: _id }),
  ]);
  res.json({ data: { _id, status } });
});
