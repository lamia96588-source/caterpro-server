import type { ObjectId } from "mongodb";
import { packages, type MenuItem } from "../../db/collections.js";
import { joinBusiness, joinCategory, publicPackages } from "../packages/queries.js";

export interface CatalogueItem {
  _id: ObjectId;
  /** A short name for the model. It cannot copy a long id wrongly this way. */
  code: string;
  name: string;
  summary: string;
  image: string;
  pricePerPerson: number;
  minGuests: number;
  menu: Pick<MenuItem, "name" | "description" | "course">[];
  extras: string[];
  category: { name: string; slug: string };
  business?: { name: string; address: string };
}

/** Only packages that can be booked right now, read again for every question. */
export async function loadCatalogue(): Promise<CatalogueItem[]> {
  const items = await packages
    .aggregate<Omit<CatalogueItem, "code">>([
      { $match: publicPackages },
      { $sort: { createdAt: -1, _id: 1 } },
      { $limit: 80 },
      ...joinCategory,
      ...joinBusiness,
      {
        $project: {
          name: 1,
          summary: 1,
          image: { $first: "$images" },
          pricePerPerson: 1,
          minGuests: 1,
          "menu.name": 1,
          "menu.description": 1,
          "menu.course": 1,
          extras: 1,
          "category._id": 1,
          "category.name": 1,
          "category.slug": 1,
          "business.name": 1,
          "business.address": 1,
        },
      },
    ])
    .toArray();
  return items.map((item, index) => ({ ...item, code: `P${index + 1}` }));
}

export const describeCatalogue = (items: CatalogueItem[]) =>
  JSON.stringify(
    items.map(({ code, name, summary, pricePerPerson, minGuests, menu, extras, category, business }) => ({
      code,
      name,
      category: category?.name,
      caterer: business,
      summary,
      pricePerPersonBdt: pricePerPerson,
      minGuests,
      menu,
      extras,
    })),
  );
