import { Router } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { bookings, users, type BookingDoc } from "../../db/collections.js";
import { containsText } from "../../db/filters.js";
import { toObjectId } from "../../http/object-id.js";
import { dayRange, toEventTime } from "../bookings/event-time.js";
import { ACTIVE, findBooking, listBookings, moveBooking } from "../bookings/queries.js";

export const adminBookingRoutes = Router();

const id = z.string().refine(ObjectId.isValid).optional().catch(undefined);

const filterQuery = z.object({
  search: z.string().trim().max(80).catch(""),
  manager: id,
  customer: id,
  date: z.string().catch(""),
  payment: z.enum(["pending", "paid", "failed", "refunded"]).optional().catch(undefined),
});

adminBookingRoutes.get("/", async (req, res) => {
  const { search, manager, customer, date, payment } = filterQuery.parse(req.query);
  const filters: Filter<BookingDoc>[] = [{}];

  if (search) {
    const people = await users
      .find({ name: containsText(search) }, { projection: { _id: 1 } })
      .toArray();
    filters.push({ customerId: { $in: people.map(({ _id }) => _id) } });
  }
  if (manager) filters.push({ managerId: new ObjectId(manager) });
  if (customer) filters.push({ customerId: new ObjectId(customer) });
  if (payment) filters.push({ paymentStatus: payment });
  const day = toEventTime(date, "00:00");
  if (day) filters.push({ eventAt: dayRange(day) });

  res.json(await listBookings({ $and: filters }, req.query));
});

/** Caterers for the filter list: everyone who has at least one booking. */
adminBookingRoutes.get("/managers", async (_req, res) => {
  const data = await bookings
    .aggregate([
      { $group: { _id: "$managerId" } },
      {
        $lookup: {
          from: "businesses",
          localField: "_id",
          foreignField: "managerId",
          as: "business",
        },
      },
      { $project: { name: { $ifNull: [{ $first: "$business.name" }, "No business name"] } } },
      { $sort: { name: 1 } },
    ])
    .toArray();
  res.json({ data });
});

adminBookingRoutes.get("/:id", async (req, res) => {
  res.json({ data: await findBooking({ _id: toObjectId(req.params.id, "This booking") }) });
});

/** For reported problems and fraud. A completed booking can no longer be cancelled. */
adminBookingRoutes.post("/:id/cancel", async (req, res) => {
  const { reason } = z
    .strictObject({ reason: z.string().trim().min(5, "Write the reason.").max(300) })
    .parse(req.body);
  const data = await moveBooking(
    { _id: toObjectId(req.params.id, "This booking") },
    ["pending", ...ACTIVE],
    "cancelled",
    { cancellationReason: reason },
  );
  res.json({ data });
});
