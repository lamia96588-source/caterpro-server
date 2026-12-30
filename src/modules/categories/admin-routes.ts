import { Router } from "express";
import { MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { requireRole, requireUser } from "../../access/guards.js";
import { categories, packages } from "../../db/collections.js";
import { conflict, notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";

export const adminCategoryRoutes = Router();

adminCategoryRoutes.use(requireUser, requireRole("admin"));

const categoryInput = z.strictObject({
  name: z.string().trim().min(3, "Use at least 3 characters.").max(50),
  description: z.string().trim().min(10, "Use at least 10 characters.").max(160),
  image: z
    .string()
    .regex(/^(https:\/\/|\/images\/)\S+$/, "Use an https image link."),
});

const toSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** The unique index on slug decides, so two requests at once cannot both win. */
async function rejectDuplicates<T>(write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw conflict("A category with this name already exists.");
    }
    throw error;
  }
}

adminCategoryRoutes.post("/", async (req, res) => {
  const input = categoryInput.parse(req.body);
  const category = {
    _id: new ObjectId(),
    ...input,
    slug: toSlug(input.name),
    createdAt: new Date(),
  };
  await rejectDuplicates(categories.insertOne(category));
  res.status(201).json({ data: category });
});

adminCategoryRoutes.patch("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This category");
  const input = categoryInput.partial().parse(req.body);
  const slug = input.name ? { slug: toSlug(input.name) } : {};

  const data = await rejectDuplicates(
    categories.findOneAndUpdate(
      { _id },
      { $set: { ...input, ...slug } },
      { returnDocument: "after" },
    ),
  );
  if (!data) throw notFound("This category");
  res.json({ data });
});

adminCategoryRoutes.delete("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This category");
  if (await packages.findOne({ categoryId: _id }, { projection: { _id: 1 } })) {
    throw conflict("Packages still use this category. Move them first.");
  }
  const { deletedCount } = await categories.deleteOne({ _id });
  if (!deletedCount) throw notFound("This category");
  res.status(204).end();
});
