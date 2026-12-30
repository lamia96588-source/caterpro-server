import { Router } from "express";
import { z } from "zod";
import { packages } from "../../db/collections.js";
import { notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import {
  cardFields,
  joinBusiness,
  joinCategory,
  publicPackages,
} from "./queries.js";

export const packageRoutes = Router();

const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  limit: z.coerce.number().int().min(1).max(24).catch(9),
});

packageRoutes.get("/", async (req, res) => {
  const { page, limit } = listQuery.parse(req.query);

  const [data, total] = await Promise.all([
    packages
      .aggregate([
        { $match: publicPackages },
        { $sort: { createdAt: -1, _id: 1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        ...joinCategory,
        cardFields,
      ])
      .toArray(),
    packages.countDocuments(publicPackages),
  ]);

  res.json({
    data,
    meta: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  });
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
      { $unset: ["isHidden", "archivedAt", "managerId", "categoryId"] },
    ])
    .toArray();

  if (!data) throw notFound("This package");
  res.json({ data });
});
