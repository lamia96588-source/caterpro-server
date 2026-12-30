import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, unknownRoute } from "./http/errors.js";

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json({ limit: "200kb" }));

app.get("/", (_req, res) => {
  res.json({ service: "CaterPro API", status: "ok" });
});

app.use(unknownRoute);
app.use(errorHandler);
