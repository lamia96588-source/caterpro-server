import { Router } from "express";
import type { Filter, Sort } from "mongodb";
import { z } from "zod";
import { containsText } from "../../db/filters.js";
import { categories, packages, type PackageDoc } from "../../db/collections.js";
import { notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { listReviews } from "../reviews/reviews.js";
import {
  cardFields,
  joinBusiness,
  joinCategory,
  publicPackages,
} from "./queries.js";

export const packageRoutes = Router();

const price = z.coerce.number().min(0).max(1_000_000);

const listQuery = pageQuery.extend({
  search: z.string().trim().max(80).catch(""),
  category: z.string().trim().max(60).catch(""),
  // An empty box in the filter form means "no limit", not zero
  minPrice: z.preprocess((value) => value || undefined, price.optional()).catch(undefined),
  maxPrice: z.preprocess((value) => value || undefined, price.optional()).catch(undefined),
  sort: z.enum(["newest", "price-asc", "price-desc"]).catch("newest"),
});

const sortOrders: Record<z.infer<typeof listQuery>["sort"], Sort> = {
  newest: { createdAt: -1, _id: 1 },
  "price-asc": { pricePerPerson: 1, _id: 1 },
  "price-desc": { pricePerPerson: -1, _id: 1 },
};

packageRoutes.get("/", async (req, res) => {
  const { search, category, minPrice, maxPrice, sort, page, limit } = listQuery.parse(req.query);
  const match: Filter<PackageDoc> = { ...publicPackages };

  if (search) match.name = containsText(search);
  if (minPrice !== undefined || maxPrice !== undefined) {
    match.pricePerPerson = {
      ...(minPrice !== undefined && { $gte: minPrice }),
      ...(maxPrice !== undefined && { $lte: maxPrice }),
    };
  }
  if (category) {
    const found = await categories.findOne({ slug: category }, { projection: { _id: 1 } });
    match.categoryId = { $in: found ? [found._id] : [] };
  }

  res.json(
    await findPage(packages, {
      match,
      sort: sortOrders[sort],
      stages: [...joinCategory, cardFields],
      page,
      limit,
    }),
  );
});

packageRoutes.get("/featured", async (_req, res) => {
  const data = await packages
    .aggregate([
      { $match: { ...publicPackages, isFeatured: true } },
      { $sort: { createdAt: -1, _id: 1 } },
      { $limit: 6 },
      ...joinCategory,
      cardFields,
    ])
    .toArray();

  res.json({ data });
});

packageRoutes.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This package");

  const [data] = await packages
    .aggregate([
      { $match: { ...publicPackages, _id } },
      ...joinCategory,
      ...joinBusiness,
      { $unset: ["isHidden", "isSuspended", "archivedAt", "managerId", "categoryId"] },
    ])
    .toArray();

  if (!data) throw notFound("This package");
  res.json({ data });
});

packageRoutes.get("/:id/reviews", async (req, res) => {
  res.json(await listReviews(toObjectId(req.params.id, "This package"), req.query));
});
