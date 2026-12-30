import type { RequestHandler } from "express";
import { rateLimits } from "../db/collections.js";
import { HttpError } from "./errors.js";

/** Counted in the database, because serverless instances do not share memory. */
export const limitRequests =
  (name: string, max: number, minutes: number): RequestHandler =>
  async (req, _res, next) => {
    const windowMs = minutes * 60_000;
    const window = Math.floor(Date.now() / windowMs);
    const entry = await rateLimits.findOneAndUpdate(
      { _id: `${name}:${req.ip}:${window}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) } },
      { upsert: true, returnDocument: "after" },
    );
    if (entry && entry.count > max) {
      throw new HttpError(
        429,
        "too_many_requests",
        `You have sent many messages. Please wait ${minutes} minutes and try again.`,
      );
    }
    next();
  };
