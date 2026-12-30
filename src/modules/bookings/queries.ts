import type { Filter } from "mongodb";
import { z } from "zod";
import { bookings, type BookingDoc, type BookingStatus } from "../../db/collections.js";
import { conflict, notFound } from "../../http/errors.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinBusiness } from "../packages/queries.js";

export const ACTIVE: BookingStatus[] = ["confirmed", "preparing", "in_progress"];

/** For `$group` stages: the event is done and the customer still has to pay. */
export const isAwaitingPayment = {
  $and: [
    { $eq: ["$status", "completed"] },
    { $not: [{ $in: ["$paymentStatus", ["paid", "refunded"]] }] },
  ],
};

/** The tabs people see. Each one covers one or more statuses. */
const groups = {
  all: {},
  pending: { status: "pending" },
  active: { status: { $in: ACTIVE } },
  upcoming: { status: { $in: ["confirmed", "preparing"] } },
  ongoing: { status: "in_progress" },
  completed: { status: "completed" },
  unpaid: { status: "completed", paymentStatus: { $nin: ["paid", "refunded"] } },
  rejected: { status: "rejected" },
  cancelled: { status: "cancelled" },
} satisfies Record<string, Filter<BookingDoc>>;

const bookingQuery = pageQuery.extend({
  group: z.enum(Object.keys(groups) as [keyof typeof groups]).catch("all"),
});

export const joinCustomer = [
  {
    $lookup: {
      from: "user",
      localField: "customerId",
      foreignField: "_id",
      pipeline: [{ $project: { _id: 0, name: 1, email: 1, image: 1 } }],
      as: "customer",
    },
  },
  { $set: { customer: { $first: "$customer" } } },
];

const joinPeople = [...joinCustomer, ...joinBusiness];

/** Pass the owner, `{ customerId }` or `{ managerId }`. Only the admin may leave it open. */
export function listBookings(owner: Filter<BookingDoc>, query: unknown) {
  const { group, page, limit } = bookingQuery.parse(query);
  const byEventDate = ["active", "upcoming", "ongoing"].includes(group);

  return findPage(bookings, {
    match: { $and: [owner, groups[group]] },
    sort: byEventDate ? { eventAt: 1, _id: 1 } : { createdAt: -1, _id: 1 },
    stages: [...joinPeople, { $unset: ["package.menu", "history"] }],
    page,
    limit,
  });
}

export async function findBooking(filter: Filter<BookingDoc>) {
  const [booking] = await bookings.aggregate([{ $match: filter }, ...joinPeople]).toArray();
  if (!booking) throw notFound("This booking");
  return booking;
}

/**
 * The status is part of the filter, so of two requests at the same moment
 * only one can succeed.
 */
export async function moveBooking(
  filter: Filter<BookingDoc>,
  from: BookingStatus | BookingStatus[],
  to: BookingStatus,
  changes: Partial<BookingDoc> = {},
) {
  const now = new Date();
  const { matchedCount } = await bookings.updateOne(
    { ...filter, status: { $in: [from].flat() } },
    {
      $set: { ...changes, status: to, updatedAt: now },
      $push: { history: { status: to, at: now } },
    },
  );
  if (!matchedCount) {
    await findBooking(filter); // 404 when it is not theirs
    throw conflict("This booking has already changed. Refresh the page to see its status.");
  }
  return findBooking(filter);
}
