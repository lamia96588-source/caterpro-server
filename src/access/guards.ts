import type { Request, RequestHandler } from "express";
import { errors } from "jose";
import { ObjectId } from "mongodb";
import { users, type Role, type UserDoc } from "../db/collections.js";
import { forbidden, unauthenticated } from "../http/errors.js";
import { verifyToken } from "./verify-token.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserDoc;
    }
  }
}

/**
 * Checks the token, then loads the user. The role and status come from the
 * database and not the token, so a change by the admin takes effect at once.
 */
export const requireUser: RequestHandler = async (req, _res, next) => {
  const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
  if (scheme !== "Bearer" || !token) throw unauthenticated();

  let userId: string;
  try {
    userId = await verifyToken(token);
  } catch (error) {
    // Key server unreachable is our problem, not a bad login
    if (!(error instanceof errors.JOSEError) || error instanceof errors.JWKSTimeout) {
      throw error;
    }
    throw unauthenticated("Your session has expired. Please log in again.");
  }

  const user = ObjectId.isValid(userId)
    ? await users.findOne({ _id: new ObjectId(userId) })
    : null;
  if (!user) throw unauthenticated();
  if (user.status !== "active") {
    throw forbidden("This account has been deactivated.");
  }

  req.user = user;
  next();
};

/** Use after requireUser: `router.use(requireUser, requireRole("admin"))`. */
export const requireRole =
  (...allowed: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!allowed.includes(currentUser(req).role)) throw forbidden();
    next();
  };

export function currentUser(req: Request): UserDoc {
  if (!req.user) throw unauthenticated();
  return req.user;
}
