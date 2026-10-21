import { createTransport } from "@sentry/core";
import { Prisma } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { scrubText, SentryErrorReporter, type ErrorContext, type ErrorReporter } from "../src/lib/error-reporter.js";
import { BusinessRuleError, NotFoundError } from "../src/lib/errors.js";
import { createLogger } from "../src/lib/logger.js";
import { createErrorHandler } from "../src/middleware/error-handler.js";

class RecordingReporter implements ErrorReporter {
  readonly reports: { error: unknown; context: ErrorContext }[] = [];
  capture(error: unknown, context: ErrorContext) {
    this.reports.push({ error, context });
  }
  async flush() {}
}

function run(error: unknown) {
  const reporter = new RecordingReporter();
  const handler = createErrorHandler(createLogger({ LOG_LEVEL: "silent", NODE_ENV: "test" }), reporter);
  const req = {
    id: "req-123",
    method: "POST",
    path: "/businesses/b1/orders/o1/confirm",
    baseUrl: "/businesses/b1/orders",
    route: { path: "/:orderId/confirm" },
    auth: { userId: "user-1" },
  } as unknown as Request;
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    locals: { mountPattern: "/businesses/:businessId/orders" },
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: unknown) {
      sent.body = body;
    },
  } as unknown as Response;
  handler(error, req, res, (() => {}) as NextFunction);
  return { reporter, sent };
}

describe("which errors are reported", () => {
  it("reports unexpected failures once, with route pattern, request and user — and hides details from the client", () => {
    const { reporter, sent } = run(new TypeError("cannot read properties of undefined"));
    expect(sent).toEqual({ status: 500, body: { error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId: "req-123" } } });
    expect(reporter.reports).toHaveLength(1);
    expect(reporter.reports[0]!.context).toEqual({
      process: "api",
      requestId: "req-123",
      method: "POST",
      path: "/businesses/:businessId/orders/:orderId/confirm",
      userId: "user-1",
    });
  });

  it.each([
    ["not found", new NotFoundError("Order")],
    ["business rule", new BusinessRuleError("Out of stock", "OUT_OF_STOCK")],
    ["unique violation", new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" })],
  ])("does not report expected errors (%s)", (_name, error) => {
    expect(run(error).reporter.reports).toHaveLength(0);
  });
});

describe("Sentry integration (real SDK, in-memory transport)", () => {
  it("sends the error with its context and without any secret", async () => {
    const envelopes: string[] = [];
    const reporter = new SentryErrorReporter({
      dsn: "https://public@o0.ingest.sentry.io/0",
      environment: "test",
      release: "abc123",
      transport: (options) =>
        createTransport(options, async (request) => {
          envelopes.push(typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body));
          return { statusCode: 200 };
        }),
    });

    reporter.capture(new Error("Fetch failed for /orders/1?token=SECRET-ORDER-TOKEN&x=1"), {
      process: "api",
      requestId: "req-9",
      method: "GET",
      path: "/shops/demo/orders/1/invoice.pdf?token=SECRET-ORDER-TOKEN",
      userId: "user-7",
    });
    await reporter.flush(2_000);

    expect(envelopes).toHaveLength(1);
    const event = JSON.parse(envelopes[0]!.split("\n")[2]!);
    expect(event).toMatchObject({
      environment: "test",
      release: "abc123",
      tags: { process: "api", requestId: "req-9", method: "GET" },
      user: { id: "user-7" },
    });
    expect(event.exception.values[0].value).toBe("Fetch failed for /orders/1?token=[redacted]&x=1");
    expect(envelopes[0]).not.toContain("SECRET-ORDER-TOKEN");
    expect(event.request).toBeUndefined(); // nothing collected implicitly
  });

  it("scrubs every credential-like query parameter", () => {
    expect(scrubText("/x?access_token=a&refresh_token=b&signature=c&api_key=d&page=2")).toBe(
      "/x?access_token=[redacted]&refresh_token=[redacted]&signature=[redacted]&api_key=[redacted]&page=2",
    );
  });
});
