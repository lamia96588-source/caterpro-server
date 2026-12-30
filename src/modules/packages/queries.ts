import type { Filter } from "mongodb";
import type { PackageDoc } from "../../db/collections.js";

/** What a visitor may see. Every public query must include this. */
export const publicPackages: Filter<PackageDoc> = {
  isAvailable: true,
  isHidden: false,
  archivedAt: null,
  isSuspended: { $ne: true },
};

export const joinCategory = [
  {
    $lookup: {
      from: "categories",
      localField: "categoryId",
      foreignField: "_id",
      pipeline: [{ $project: { name: 1, slug: 1 } }],
      as: "category",
    },
  },
  { $set: { category: { $first: "$category" } } },
];

export const joinBusiness = [
  {
    $lookup: {
      from: "businesses",
      localField: "managerId",
      foreignField: "managerId",
      pipeline: [{ $project: { _id: 0, managerId: 0 } }],
      as: "business",
    },
  },
  { $set: { business: { $first: "$business" } } },
];

/** Only the fields a package card shows. */
export const cardFields = {
  $project: {
    name: 1,
    summary: 1,
    image: { $first: "$images" },
    pricePerPerson: 1,
    minGuests: 1,
    category: 1,
  },
};
