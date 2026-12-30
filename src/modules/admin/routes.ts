import { Router } from "express";
import { requireRole, requireUser } from "../../access/guards.js";
import { adminCategoryRoutes } from "../categories/admin-routes.js";
import { adminBookingRoutes } from "./booking-routes.js";
import { adminMessageRoutes } from "./message-routes.js";
import { adminPackageRoutes } from "./package-routes.js";
import { getPlatformSummary } from "./summary.js";
import { adminTransactionRoutes } from "./transaction-routes.js";
import { adminUserRoutes } from "./user-routes.js";

export const adminRoutes = Router();

adminRoutes.use(requireUser, requireRole("admin"));
adminRoutes.use("/users", adminUserRoutes);
adminRoutes.use("/packages", adminPackageRoutes);
adminRoutes.use("/categories", adminCategoryRoutes);
adminRoutes.use("/bookings", adminBookingRoutes);
adminRoutes.use("/transactions", adminTransactionRoutes);
adminRoutes.use("/messages", adminMessageRoutes);

adminRoutes.get("/summary", async (_req, res) => {
  res.json({ data: await getPlatformSummary() });
});
