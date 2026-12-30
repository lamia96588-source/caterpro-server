import type { ErrorRequestHandler, RequestHandler } from "express";
import { MongoServerError } from "mongodb";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Messages by field name, shown under the form inputs. */
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) =>
  new HttpError(400, "bad_request", message);
export const unauthenticated = (message = "Please log in to continue.") =>
  new HttpError(401, "unauthenticated", message);
export const forbidden = (message = "You do not have access to this.") =>
  new HttpError(403, "forbidden", message);
export const notFound = (what: string) =>
  new HttpError(404, "not_found", `${what} was not found.`);
export const conflict = (message: string) =>
  new HttpError(409, "conflict", message);

export const unavailable = (message: string) =>
  new HttpError(503, "unavailable", message);

/** MongoDB refused a second document with the same unique value. */
export const isDuplicate = (error: unknown) =>
  error instanceof MongoServerError && error.code === 11000;

export const unknownRoute: RequestHandler = () => {
  throw notFound("This endpoint");
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      fields[issue.path.join(".") || "form"] ??= issue.message;
    }
    res.status(400).json({
      error: { code: "invalid_input", message: "Please check the form.", fields },
    });
    return;
  }

  if (error instanceof HttpError) {
    const { status, code, message, fields } = error;
    res.status(status).json({ error: { code, message, fields } });
    return;
  }

  // body-parser marks bad JSON and oversized bodies with a 4xx status
  if (typeof error?.status === "number" && error.status < 500) {
    res.status(error.status).json({
      error: { code: "bad_request", message: "The request could not be read." },
    });
    return;
  }

  console.error(error);
  res.status(500).json({
    error: {
      code: "server_error",
      message: "Something went wrong on our side. Please try again.",
    },
  });
};
