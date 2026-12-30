import { Router } from "express";
import { listTestimonials } from "./reviews.js";

export const reviewRoutes = Router();

reviewRoutes.get("/", async (_req, res) => {
  res.json({ data: await listTestimonials() });
});
