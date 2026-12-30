import { Router } from "express";
import { categories } from "../../db/collections.js";
import { publicPackages } from "../packages/queries.js";

export const categoryRoutes = Router();

categoryRoutes.get("/", async (_req, res) => {
  const data = await categories
    .aggregate([
      {
        $lookup: {
          from: "packages",
          localField: "_id",
          foreignField: "categoryId",
          pipeline: [{ $match: publicPackages }, { $project: { _id: 1 } }],
          as: "packages",
        },
      },
      { $set: { packageCount: { $size: "$packages" } } },
      { $unset: ["packages", "createdAt"] },
      { $sort: { name: 1 } },
    ])
    .toArray();

  res.json({ data });
});
