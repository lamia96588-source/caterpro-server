import { Router } from "express";
import { z } from "zod";
import { contactMessages } from "../../db/collections.js";
import { notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";

/** Messages from the contact page, which is also where people report a booking. */
export const adminMessageRoutes = Router();

const listQuery = pageQuery.extend({ group: z.enum(["open", "handled"]).catch("open") });

adminMessageRoutes.get("/", async (req, res) => {
  const { group, page, limit } = listQuery.parse(req.query);
  res.json(
    await findPage(contactMessages, {
      match: { isHandled: group === "handled" },
      sort: { createdAt: -1, _id: 1 },
      page,
      limit,
    }),
  );
});

adminMessageRoutes.patch("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This message");
  const $set = z.strictObject({ isHandled: z.boolean() }).parse(req.body);
  const { matchedCount } = await contactMessages.updateOne({ _id }, { $set });
  if (!matchedCount) throw notFound("This message");
  res.json({ data: { _id, ...$set } });
});
