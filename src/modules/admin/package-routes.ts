import { Router, type Request } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { categories, packages, type PackageDoc } from "../../db/collections.js";
import { containsText } from "../../db/filters.js";
import { notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinBookingCount, packageInput, tableStages, toStoredFields } from "../packages/editing.js";
import { joinBusiness, joinCategory, publicPackages } from "../packages/queries.js";

export const adminPackageRoutes = Router();

const visibilities: Record<string, Filter<PackageDoc>> = {
  public: publicPackages,
  hidden: { isHidden: true },
  "off-sale": { isAvailable: false },
};

const listQuery = pageQuery.extend({
  search: z.string().trim().max(80).catch(""),
  category: z.string().trim().max(60).catch(""),
  manager: z.string().refine(ObjectId.isValid).optional().catch(undefined),
  visibility: z.string().catch(""),
});

adminPackageRoutes.get("/", async (req, res) => {
  const { search, category, manager, visibility, page, limit } = listQuery.parse(req.query);
  const match: Filter<PackageDoc> = { archivedAt: null };

  if (Object.hasOwn(visibilities, visibility)) Object.assign(match, visibilities[visibility]);
  if (search) match.name = containsText(search);
  if (manager) match.managerId = new ObjectId(manager);
  if (category) {
    const found = await categories.findOne({ slug: category }, { projection: { _id: 1 } });
    match.categoryId = { $in: found ? [found._id] : [] };
  }

  res.json(
    await findPage(packages, {
      match,
      sort: { createdAt: -1, _id: 1 },
      stages: [...tableStages, ...joinBusiness],
      page,
      limit,
    }),
  );
});

const onePackage = (req: Request) => ({
  _id: toObjectId(req.params.id, "This package"),
  archivedAt: null,
});

async function change(req: Request, $set: Partial<PackageDoc>) {
  const filter = onePackage(req);
  const { matchedCount } = await packages.updateOne(filter, { $set });
  if (!matchedCount) throw notFound("This package");
  return { data: { _id: filter._id } };
}

adminPackageRoutes.get("/:id", async (req, res) => {
  const [data] = await packages
    .aggregate([
      { $match: onePackage(req) },
      ...joinCategory,
      ...joinBookingCount,
      ...joinBusiness,
    ])
    .toArray();
  if (!data) throw notFound("This package");
  res.json({ data });
});

adminPackageRoutes.put("/:id", async (req, res) => {
  res.json(await change(req, await toStoredFields(packageInput.parse(req.body))));
});

adminPackageRoutes.patch("/:id/visibility", async (req, res) => {
  res.json(await change(req, z.strictObject({ isHidden: z.boolean() }).parse(req.body)));
});

/** Featured packages are shown on the home page. */
adminPackageRoutes.patch("/:id/featured", async (req, res) => {
  res.json(await change(req, z.strictObject({ isFeatured: z.boolean() }).parse(req.body)));
});

adminPackageRoutes.delete("/:id", async (req, res) => {
  await change(req, { archivedAt: new Date() });
  res.status(204).end();
});
