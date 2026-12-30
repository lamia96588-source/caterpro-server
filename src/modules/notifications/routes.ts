import { Router } from "express";
import { currentUser, requireUser } from "../../access/guards.js";
import { notifications } from "../../db/collections.js";
import { findPage, pageQuery } from "../../http/pagination.js";

export const notificationRoutes = Router();

notificationRoutes.use(requireUser);

notificationRoutes.get("/", async (req, res) => {
  const { _id: userId } = currentUser(req);
  res.json(
    await findPage(notifications, {
      match: { userId },
      sort: { createdAt: -1, _id: -1 },
      stages: [{ $unset: ["key", "userId"] }],
      ...pageQuery.parse(req.query),
    }),
  );
});

/** Small answer for the bell, which asks again every minute. */
notificationRoutes.get("/unread", async (req, res) => {
  const { _id: userId } = currentUser(req);
  const [count, latest] = await Promise.all([
    notifications.countDocuments({ userId, readAt: null }),
    notifications.findOne(
      { userId, readAt: null },
      { sort: { createdAt: -1, _id: -1 }, projection: { title: 1 } },
    ),
  ]);
  res.json({ data: { count, latest } });
});

notificationRoutes.post("/read", async (req, res) => {
  const { _id: userId } = currentUser(req);
  await notifications.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ data: { count: 0 } });
});
