import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { categories, COURSES } from "../../db/collections.js";
import { HttpError } from "../../http/errors.js";
import { joinCategory } from "./queries.js";

/** Shared by the manager who owns a package and the admin who may correct it. */
const image = z
  .string()
  .trim()
  .max(500)
  .regex(/^(https:\/\/|\/images\/)\S+$/, "Use an image link that starts with https://");

export const packageInput = z.strictObject({
  name: z.string().trim().min(3, "Use at least 3 characters.").max(80),
  summary: z.string().trim().min(10, "Use at least 10 characters.").max(140),
  description: z.string().trim().min(20, "Use at least 20 characters.").max(1500),
  categoryId: z.string().min(1, "Choose a category."),
  images: z.array(image).min(1, "Add at least one image.").max(5, "Add at most 5 images."),
  pricePerPerson: z
    .int("Enter a whole number.")
    .min(50, "The lowest price is BDT 50.")
    .max(100_000, "The highest price is BDT 100,000."),
  minGuests: z.int("Enter a whole number.").min(1, "Enter at least 1.").max(5000, "Enter at most 5,000."),
  menu: z
    .array(
      z.strictObject({
        name: z.string().trim().min(2, "Name this item.").max(80),
        description: z.string().trim().min(3, "Describe this item.").max(200),
        course: z.enum(COURSES, "Choose a food category."),
        image: image.optional(),
      }),
    )
    .min(1, "Add at least one menu item.")
    .max(40, "Add at most 40 menu items."),
  extras: z.array(z.string().trim().min(1).max(160)).max(12, "Add at most 12 lines."),
  isAvailable: z.boolean(),
});

export async function toStoredFields(input: z.infer<typeof packageInput>) {
  const { categoryId, menu, ...rest } = input;
  const category = ObjectId.isValid(categoryId)
    ? await categories.findOne({ _id: new ObjectId(categoryId) })
    : null;
  if (!category) {
    const message = "Choose a category from the list.";
    throw new HttpError(400, "invalid_input", message, { categoryId: message });
  }
  return {
    ...rest,
    categoryId: category._id,
    menu: menu.map((item) => ({ id: randomUUID(), ...item })),
    updatedAt: new Date(),
  };
}

export const joinBookingCount = [
  {
    $lookup: {
      from: "bookings",
      localField: "_id",
      foreignField: "packageId",
      pipeline: [{ $count: "total" }],
      as: "bookings",
    },
  },
  { $set: { bookingCount: { $ifNull: [{ $first: "$bookings.total" }, 0] } } },
  { $unset: ["bookings", "archivedAt"] },
];

/** Joins for a row in a package table. */
export const tableStages = [
  ...joinCategory,
  ...joinBookingCount,
  { $set: { image: { $first: "$images" }, menuCount: { $size: "$menu" } } },
  { $unset: ["menu", "description", "extras", "images"] },
];
