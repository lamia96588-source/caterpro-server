import { Router, type Request } from "express";
import { z } from "zod";
import { currentUser } from "../../access/guards.js";
import { bookings, type BookingStatus } from "../../db/collections.js";
import { conflict } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { dayRange } from "../bookings/event-time.js";
import { ACTIVE, findBooking, listBookings, moveBooking } from "../bookings/queries.js";

/** Mounted under /api/manager, which already checks the role. */
export const managerBookingRoutes = Router();

const ownBooking = (req: Request) => ({
  _id: toObjectId(req.params.id, "This booking"),
  managerId: currentUser(req)._id,
});

managerBookingRoutes.get("/", async (req, res) => {
  res.json(await listBookings({ managerId: currentUser(req)._id }, req.query));
});

managerBookingRoutes.get("/:id", async (req, res) => {
  const filter = ownBooking(req);
  const booking = await findBooking(filter);
  const sameDayEvents = await bookings.countDocuments({
    managerId: filter.managerId,
    _id: { $ne: filter._id },
    status: { $in: ACTIVE },
    eventAt: dayRange(booking.eventAt),
  });
  res.json({ data: { ...booking, sameDayEvents } });
});

managerBookingRoutes.post("/:id/accept", async (req, res) => {
  const filter = ownBooking(req);
  const { eventAt } = await findBooking(filter);
  if (eventAt < new Date()) throw conflict("The event date has already passed.");
  res.json({ data: await moveBooking(filter, "pending", "confirmed") });
});

managerBookingRoutes.post("/:id/reject", async (req, res) => {
  const { reason } = z
    .strictObject({
      reason: z.string().trim().min(5, "Tell the customer why.").max(300),
    })
    .parse(req.body);
  res.json({
    data: await moveBooking(ownBooking(req), "pending", "rejected", { rejectionReason: reason }),
  });
});

/** Each step can only follow the one before it. */
const previousStep = {
  preparing: "confirmed",
  in_progress: "preparing",
  completed: "in_progress",
} satisfies Partial<Record<BookingStatus, BookingStatus>>;

managerBookingRoutes.post("/:id/progress", async (req, res) => {
  const { status } = z
    .strictObject({ status: z.enum(["preparing", "in_progress", "completed"]) })
    .parse(req.body);
  res.json({ data: await moveBooking(ownBooking(req), previousStep[status], status) });
});
