import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, unknownRoute } from "./http/errors.js";
import { accountRoutes } from "./modules/account/routes.js";
import { bookingRoutes } from "./modules/bookings/routes.js";
import { adminCategoryRoutes } from "./modules/categories/admin-routes.js";
import { categoryRoutes } from "./modules/categories/routes.js";
import { contactRoutes } from "./modules/contact/routes.js";
import { managerRoutes } from "./modules/manager/routes.js";
import { packageRoutes } from "./modules/packages/routes.js";
import { paymentRoutes } from "./modules/payments/routes.js";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json({ limit: "200kb" }));

app.get("/", (_req, res) => {
  res.json({ service: "CaterPro API", status: "ok" });
});

app.use("/api/categories", categoryRoutes);
app.use("/api/packages", packageRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/account", accountRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api/admin/categories", adminCategoryRoutes);

app.use(unknownRoute);
app.use(errorHandler);
