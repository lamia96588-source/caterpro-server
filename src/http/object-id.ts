import { ObjectId } from "mongodb";
import { notFound } from "./errors.js";

/** A malformed id can never match a document, so it is a 404, not a crash. */
export function toObjectId(value: unknown, what: string): ObjectId {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value)) {
    throw notFound(what);
  }
  return new ObjectId(value);
}
