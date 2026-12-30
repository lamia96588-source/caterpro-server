import type { Collection, Document, Filter, Sort } from "mongodb";
import { z } from "zod";

/** Bad values fall back instead of failing, so an edited URL still works. */
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  limit: z.coerce.number().int().min(1).max(24).catch(9),
});

interface PageOptions<T> {
  match: Filter<T>;
  sort: Sort;
  /** Joins and projections, run only on the rows of this page. */
  stages?: Document[];
  page: number;
  limit: number;
}

export async function findPage<T extends Document>(
  collection: Collection<T>,
  { match, sort, stages = [], page, limit }: PageOptions<T>,
) {
  const [data, total] = await Promise.all([
    collection
      .aggregate([
        { $match: match },
        { $sort: sort },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        ...stages,
      ])
      .toArray(),
    collection.countDocuments(match),
  ]);

  return {
    data,
    meta: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
}
