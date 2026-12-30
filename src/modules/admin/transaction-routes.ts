import { Router } from "express";
import type { Filter } from "mongodb";
import { z } from "zod";
import { PAYMENT_STATUSES, payments, type PaymentDoc } from "../../db/collections.js";
import { containsText } from "../../db/filters.js";
import { notFound } from "../../http/errors.js";
import { toObjectId } from "../../http/object-id.js";
import { findPage, pageQuery } from "../../http/pagination.js";
import { joinCustomer } from "../bookings/queries.js";
import { joinBusiness } from "../packages/queries.js";

export const adminTransactionRoutes = Router();

const listQuery = pageQuery.extend({
  search: z.string().trim().max(80).catch(""),
  group: z.enum(PAYMENT_STATUSES).optional().catch(undefined),
});

const joinPeople = [...joinCustomer, ...joinBusiness];

adminTransactionRoutes.get("/", async (req, res) => {
  const { search, group, page, limit } = listQuery.parse(req.query);
  const match: Filter<PaymentDoc> = group ? { status: group } : {};
  if (search) {
    match.$or = [{ transactionId: containsText(search) }, { bookingCode: containsText(search) }];
  }
  res.json(
    await findPage(payments, {
      match,
      sort: { createdAt: -1, _id: 1 },
      stages: joinPeople,
      page,
      limit,
    }),
  );
});

adminTransactionRoutes.get("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id, "This transaction");
  const [data] = await payments.aggregate([{ $match: { _id } }, ...joinPeople]).toArray();
  if (!data) throw notFound("This transaction");
  res.json({ data });
});
