import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { bookings, reviews, type BookingDoc } from "../../db/collections.js";
import { conflict, isDuplicate, notFound } from "../../http/errors.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { notify } from "../notifications/notify.js";

const reviewInput = z.strictObject({
  rating: z.int("Choose a rating.").min(1, "Choose a rating.").max(5),
  comment: z
    .string()
    .trim()
    .min(10, "Write at least 10 characters.")
    .max(600, "Keep it under 600 characters."),
});

export async function addReview(ownBooking: Filter<BookingDoc>, body: unknown) {
  const input = reviewInput.parse(body);
  const booking = await bookings.findOne(ownBooking);
  if (!booking) throw notFound("This booking");
  if (booking.status !== "completed") {
    throw conflict("You can review the service after the event is completed.");
  }

  const { _id: bookingId, packageId, managerId, customerId } = booking;
  const review = {
    _id: new ObjectId(),
    bookingId,
    packageId,
    managerId,
    customerId,
    ...input,
    createdAt: new Date(),
  };
  try {
    await reviews.insertOne(review);
  } catch (error) {
    if (isDuplicate(error)) throw conflict("You have already reviewed this booking.");
    throw error;
  }

  await notify({
    event: "review",
    bookingId,
    userId: managerId,
    title: `New ${input.rating}-star review`,
    text: `For ${booking.package.name}, booking ${booking.code}.`,
  });
  return review;
}

/** Reviews are public, so only the first name is shown. */
const publicReview = [
  { $lookup: { from: "user", localField: "customerId", foreignField: "_id", as: "customer" } },
  {
    $project: {
      rating: 1,
      comment: 1,
      createdAt: 1,
      customerName: {
        $first: { $split: [{ $ifNull: [{ $first: "$customer.name" }, "Customer"] }, " "] },
      },
    },
  },
];

export async function listReviews(packageId: ObjectId, query: unknown) {
  const [page, [summary]] = await Promise.all([
    findPage(reviews, {
      match: { packageId },
      sort: { createdAt: -1, _id: -1 },
      stages: publicReview,
      ...pageQuery.parse(query),
    }),
    reviews
      .aggregate([
        { $match: { packageId } },
        { $group: { _id: null, average: { $avg: "$rating" } } },
      ])
      .toArray(),
  ]);
  return { ...page, meta: { ...page.meta, average: summary?.average ?? null } };
}

/** For the home page: the newest good reviews, with the package they are about. */
export const listTestimonials = () =>
  reviews
    .aggregate([
      { $match: { rating: { $gte: 4 } } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 3 },
      { $lookup: { from: "bookings", localField: "bookingId", foreignField: "_id", as: "booking" } },
      { $set: { packageName: { $first: "$booking.package.name" } } },
      publicReview[0]!,
      { $project: { ...publicReview[1]!.$project, packageName: 1 } },
    ])
    .toArray();
