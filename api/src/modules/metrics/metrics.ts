import type { RequestHandler } from "express";
import { routePattern } from "../../http/route-pattern.js";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import type { Backlog, BacklogRepository } from "./backlog.repository.js";

/**
 * Prometheus metrics on a private registry (no globals: tests and multiple apps stay isolated).
 * HTTP metrics are labelled by ROUTE PATTERN, never by raw URL: IDs in labels would create one
 * time series per order/product and overwhelm the metrics server.
 */
export class Metrics {
  readonly registry = new Registry();
  private readonly requests: Counter<"method" | "route" | "status">;
  private readonly duration: Histogram<"method" | "route">;
  /** Backlog read once per scrape and shared by every gauge of that scrape. */
  private snapshot: Promise<Backlog> | null = null;

  constructor(private readonly backlog: BacklogRepository) {
    collectDefaultMetrics({ register: this.registry });

    this.requests = new Counter({
      name: "http_requests_total",
      help: "HTTP requests by method, route pattern and status class",
      labelNames: ["method", "route", "status"],
      registers: [this.registry],
    });
    this.duration = new Histogram({
      name: "http_request_duration_seconds",
      help: "HTTP request duration by method and route pattern",
      labelNames: ["method", "route"],
      buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });

    const metrics = this;
    const gauge = (name: string, help: string, pick: (b: Backlog) => number) =>
      new Gauge({
        name,
        help,
        registers: [this.registry],
        async collect() {
          this.set(pick(await (metrics.snapshot ?? metrics.backlog.read())));
        },
      });
    gauge("outbox_emails_pending", "Emails waiting to be sent", (b) => b.emailsPending);
    gauge("outbox_emails_failed", "Emails that gave up after all retries", (b) => b.emailsFailed);
    gauge("outbox_oldest_pending_email_seconds", "Age of the oldest unsent email", (b) => b.oldestPendingEmailSeconds);
    gauge("push_notifications_pending", "Push notifications waiting to be delivered", (b) => b.pushesPending);
    gauge("push_notifications_failed", "Push notifications that gave up", (b) => b.pushesFailed);
    gauge("orders_overdue_for_confirmation", "Pending orders past their confirmation deadline (worker should re-route)", (b) => b.ordersOverdueForConfirmation);
    gauge("orders_escalated", "Pending orders no location could take (managers must act)", (b) => b.ordersEscalated);
  }

  /** Renders all metrics; the backlog is queried exactly once for this scrape and never reused. */
  async render(): Promise<string> {
    this.snapshot = this.backlog.read();
    try {
      return await this.registry.metrics();
    } finally {
      this.snapshot = null;
    }
  }

  /** Records every request once it finishes. */
  middleware(): RequestHandler {
    return (req, res, next) => {
      const stop = this.duration.startTimer();
      res.on("finish", () => {
        const route = routePattern(req, res) ?? "unmatched";
        stop({ method: req.method, route });
        this.requests.inc({ method: req.method, route, status: `${Math.floor(res.statusCode / 100)}xx` });
      });
      next();
    };
  }
}
