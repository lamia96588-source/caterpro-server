import { randomUUID } from "node:crypto";
import { Router, type Request } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { currentUser } from "../../access/guards.js";
import {
  businesses,
  categories,
  COURSES,
  packages,
  type PackageDoc,
} from "../../db/collections.js";
import { conflict, HttpError, notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinCategory } from "../packages/queries.js";

/** Mounted under /api/manager, which already checks the role. */
export const managerPackageRoutes = Router();

const image = z
  .string()
  .trim()
  .max(500)
  .regex(/^(https:\/\/|\/images\/)\S+$/, "Use an image link that starts with https://");

const packageInput = z.strictObject({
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

async function toStoredFields(input: z.infer<typeof packageInput>) {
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

const ownPackage = (req: Request) => ({
  _id: toObjectId(req.params.id, "This package"),
  managerId: currentUser(req)._id,
  archivedAt: null,
});

const joinBookingCount = [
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
  { $unset: ["bookings", "managerId", "archivedAt"] },
];

managerPackageRoutes.get("/", async (req, res) => {
  res.json(
    await findPage(packages, {
      match: { managerId: currentUser(req)._id, archivedAt: null },
      sort: { createdAt: -1, _id: 1 },
      stages: [
        ...joinCategory,
        ...joinBookingCount,
        { $set: { image: { $first: "$images" }, menuCount: { $size: "$menu" } } },
        { $unset: ["menu", "description", "extras", "images"] },
      ],
      ...pageQuery.parse(req.query),
    }),
  );
});

managerPackageRoutes.get("/:id", async (req, res) => {
  const [data] = await packages
    .aggregate([{ $match: ownPackage(req) }, ...joinCategory, ...joinBookingCount])
    .toArray();
  if (!data) throw notFound("This package");
  res.json({ data });
});

managerPackageRoutes.post("/", async (req, res) => {
  const fields = await toStoredFields(packageInput.parse(req.body));
  const managerId = currentUser(req)._id;

  // Customers see who cooks the food, so the business comes first
  if (!(await businesses.findOne({ managerId }, { projection: { _id: 1 } }))) {
    throw conflict("Add your business details on the profile page first.");
  }

  const item: PackageDoc = {
    _id: new ObjectId(),
    managerId,
    ...fields,
    isFeatured: false,
    isHidden: false,
    archivedAt: null,
    createdAt: fields.updatedAt,
  };
  await packages.insertOne(item);
  res.status(201).json({ data: { _id: item._id } });
});

managerPackageRoutes.put("/:id", async (req, res) => {
  const filter = ownPackage(req);
  const $set = await toStoredFields(packageInput.parse(req.body));
  const { matchedCount } = await packages.updateOne(filter, { $set });
  if (!matchedCount) throw notFound("This package");
  res.json({ data: { _id: filter._id } });
});

managerPackageRoutes.patch("/:id/availability", async (req, res) => {
  const { isAvailable } = z.strictObject({ isAvailable: z.boolean() }).parse(req.body);
  const { matchedCount } = await packages.updateOne(ownPackage(req), {
    $set: { isAvailable, updatedAt: new Date() },
  });
  if (!matchedCount) throw notFound("This package");
  res.json({ data: { isAvailable } });
});

/** Archived, not erased. Bookings also keep their own copy of the package. */
managerPackageRoutes.delete("/:id", async (req, res) => {
  const { matchedCount } = await packages.updateOne(ownPackage(req), {
    $set: { archivedAt: new Date() },
  });
  if (!matchedCount) throw notFound("This package");
  res.status(204).end();
});
