import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { connectDb } from "./db/client.js";
import { errorHandler, unknownRoute } from "./http/errors.js";
import { accountRoutes } from "./modules/account/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { assistantRoutes } from "./modules/assistant/routes.js";
import { bookingRoutes } from "./modules/bookings/routes.js";
import { categoryRoutes } from "./modules/categories/routes.js";
import { contactRoutes } from "./modules/contact/routes.js";
import { managerRoutes } from "./modules/manager/routes.js";
import { notificationRoutes } from "./modules/notifications/routes.js";
import { packageRoutes } from "./modules/packages/routes.js";
import { paymentRoutes } from "./modules/payments/routes.js";
import { stripeWebhook } from "./modules/payments/webhook.js";
import { reviewRoutes } from "./modules/reviews/routes.js";

export const app = express();

// Behind Vercel's proxy, req.ip is the visitor and not the proxy
if (process.env.VERCEL) app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));
app.use("/api", async (_req, _res, next) => {
  await connectDb();
  next();
});
// Stripe signs the exact bytes, so this route must run before the JSON parser
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), stripeWebhook);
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
app.use("/api/reviews", reviewRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api/admin", adminRoutes);

app.use(unknownRoute);
app.use(errorHandler);

// Vercel may pick this file or index.ts as the entry, and needs a default export
export default app;
