import { Router, type Request } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { currentUser } from "../../access/guards.js";
import { businesses, packages, type PackageDoc } from "../../db/collections.js";
import { conflict, notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinBookingCount, packageInput, tableStages, toStoredFields } from "../packages/editing.js";
import { joinCategory } from "../packages/queries.js";

/** Mounted under /api/manager, which already checks the role. */
export const managerPackageRoutes = Router();

const ownPackage = (req: Request) => ({
  _id: toObjectId(req.params.id, "This package"),
  managerId: currentUser(req)._id,
  archivedAt: null,
});

managerPackageRoutes.get("/", async (req, res) => {
  res.json(
    await findPage(packages, {
      match: { managerId: currentUser(req)._id, archivedAt: null },
      sort: { createdAt: -1, _id: 1 },
      stages: tableStages,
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
