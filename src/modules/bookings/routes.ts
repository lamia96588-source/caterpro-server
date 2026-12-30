import { randomInt } from "node:crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { currentUser, requireRole, requireUser } from "../../access/guards.js";
import {
  bookings,
  EVENT_TYPES,
  packages,
  payments,
  type BookingDoc,
} from "../../db/collections.js";
import { HttpError, notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { countIf, sumIf } from "../../db/aggregation.js";
import { notifyStatus } from "../notifications/booking-news.js";
import { startPayment } from "../payments/checkout.js";
import { addReview } from "../reviews/reviews.js";
import { publicPackages } from "../packages/queries.js";
import { daysFromToday, toEventTime } from "./event-time.js";
import { ACTIVE, findBooking, listBookings, moveBooking } from "./queries.js";

export const bookingRoutes = Router();

bookingRoutes.use(requireUser, requireRole("customer"));

// Strict: a price, total or status sent by the browser is refused, not ignored
const bookingInput = z.strictObject({
  packageId: z.string(),
  eventType: z.enum(EVENT_TYPES, "Choose an event type."),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the event date."),
  eventTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose the serving time."),
  guests: z.int("Enter the number of guests.").min(1).max(10_000, "Enter at most 10,000 guests."),
  location: z.string().trim().min(10, "Write the full address of the venue.").max(200),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{7,18}$/, "Enter a valid phone number."),
  instructions: z.string().trim().max(1000, "Keep it under 1000 characters.").default(""),
});

const invalidField = (field: string, message: string) =>
  new HttpError(400, "invalid_input", message, { [field]: message });

// No 0, O, 1 or I, which are easy to mix up
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () =>
  `CP-${Array.from({ length: 7 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

bookingRoutes.post("/", async (req, res) => {
  const { packageId, eventDate, eventTime, ...input } = bookingInput.parse(req.body);

  const eventAt = toEventTime(eventDate, eventTime);
  if (!eventAt) throw invalidField("eventDate", "Choose a real date.");
  const days = daysFromToday(eventAt);
  if (days < 1) throw invalidField("eventDate", "Choose a date from tomorrow onwards.");
  if (days > 365) throw invalidField("eventDate", "Choose a date within the next year.");

  const _id = toObjectId(packageId, "This package");
  const item = await packages.findOne({ ...publicPackages, _id });
  if (!item) throw notFound("This package");
  if (input.guests < item.minGuests) {
    throw invalidField("guests", `This package needs at least ${item.minGuests} guests.`);
  }

  const now = new Date();
  const booking: BookingDoc = {
    _id: new ObjectId(),
    code: makeCode(),
    customerId: currentUser(req)._id,
    managerId: item.managerId,
    packageId: item._id,
    package: {
      name: item.name,
      image: item.images[0] ?? "",
      pricePerPerson: item.pricePerPerson,
      menu: item.menu,
    },
    ...input,
    eventAt,
    totalAmount: item.pricePerPerson * input.guests,
    status: "pending",
    paymentStatus: "pending",
    history: [{ status: "pending", at: now }],
    createdAt: now,
    updatedAt: now,
  };
  await bookings.insertOne(booking);
  await notifyStatus(booking);
  res.status(201).json({ data: await findBooking({ _id: booking._id }) });
});

bookingRoutes.get("/", async (req, res) => {
  res.json(await listBookings({ customerId: currentUser(req)._id }, req.query));
});

bookingRoutes.get("/summary", async (req, res) => {
  const match = { $match: { customerId: currentUser(req)._id } };
  const [[counts], [paid]] = await Promise.all([
    bookings
      .aggregate([
        match,
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            pending: countIf({ $eq: ["$status", "pending"] }),
            confirmed: countIf({ $in: ["$status", ACTIVE] }),
            completed: countIf({ $eq: ["$status", "completed"] }),
          },
        },
        { $unset: "_id" },
      ])
      .toArray(),
    payments
      .aggregate([
        match,
        { $group: { _id: null, amountPaid: sumIf({ $eq: ["$status", "paid"] }, "$amount") } },
      ])
      .toArray(),
  ]);

  res.json({
    data: {
      total: 0,
      pending: 0,
      confirmed: 0,
      completed: 0,
      ...counts,
      amountPaid: paid?.amountPaid ?? 0,
    },
  });
});

const ownBooking = (req: Parameters<typeof currentUser>[0]) => ({
  _id: toObjectId(req.params.id, "This booking"),
  customerId: currentUser(req)._id,
});

bookingRoutes.get("/:id", async (req, res) => {
  res.json({ data: await findBooking(ownBooking(req)) });
});

bookingRoutes.post("/:id/cancel", async (req, res) => {
  res.json({ data: await moveBooking(ownBooking(req), "pending", "cancelled") });
});

/** Answers with the address of the Stripe payment page. The amount is never sent by the browser. */
bookingRoutes.post("/:id/pay", async (req, res) => {
  res.json({ data: { url: await startPayment(ownBooking(req), currentUser(req)) } });
});

bookingRoutes.post("/:id/review", async (req, res) => {
  res.status(201).json({ data: await addReview(ownBooking(req), req.body) });
});
