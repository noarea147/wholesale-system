import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { AppError, ConflictError, NotFoundError } from "../lib/errors.js";
import type { Logger } from "../lib/logger.js";
import { routePattern } from "../http/route-pattern.js";
import type { ErrorReporter } from "../lib/error-reporter.js";

export const notFound: RequestHandler = (req) => {
  throw new NotFoundError(`Route ${req.method} ${req.path}`);
};

/** Errors thrown by body-parser carry `type` and `status`. */
function fromBodyParser(error: unknown): AppError | null {
  if (typeof error !== "object" || error === null || !("type" in error)) return null;
  switch ((error as { type: string }).type) {
    case "entity.parse.failed":
      return new AppError(400, "INVALID_JSON", "Request body is not valid JSON");
    case "entity.too.large":
      return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    default:
      return null;
  }
}

/** Last line of defence for races the services could not prevent (e.g. concurrent unique inserts). */
function fromPrisma(error: unknown): AppError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  if (error.code === "P2002") return new ConflictError("Resource already exists", "ALREADY_EXISTS");
  if (error.code === "P2025") return new NotFoundError("Resource");
  if (error.code === "P2003") return new ConflictError("A related resource is missing or still in use", "REFERENCE_CONFLICT");
  return null;
}

/** The route pattern (e.g. /businesses/:businessId/orders/:orderId) when known: no IDs in reports. */
export function createErrorHandler(logger: Logger, reporter: ErrorReporter): ErrorRequestHandler {
  return (error, req, res, _next) => {
    const known = error instanceof AppError ? error : (fromBodyParser(error) ?? fromPrisma(error));

    if (!known) {
      logger.error({ err: error, requestId: req.id, method: req.method, path: req.path }, "Unhandled error");
      reporter.capture(error, { process: "api", requestId: String(req.id), method: req.method, path: routePattern(req, res) ?? "unmatched", userId: req.auth?.userId });
      res.status(500).json({
        error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId: req.id },
      });
      return;
    }

    if (known.status >= 500) logger.error({ err: error, requestId: req.id }, known.message);

    res.status(known.status).json({
      error: {
        code: known.code,
        message: known.message,
        ...(known.details === undefined ? {} : { details: known.details }),
      },
    });
  };
}
