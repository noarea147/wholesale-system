import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, resetDatabase } from "./helpers.js";

const TOKEN = "metrics-token-that-is-at-least-32-characters";
const monitored = buildTestApp({ env: { METRICS_TOKEN: TOKEN } });
const unmonitored = buildTestApp();

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const scrape = () => monitored.http().get("/metrics").set("Authorization", `Bearer ${TOKEN}`);

describe("metrics endpoint", () => {
  it("is off unless a token is configured, and requires that exact token", async () => {
    await unmonitored.http().get("/metrics").expect(404);
    await monitored.http().get("/metrics").expect(401);
    await monitored.http().get("/metrics").set("Authorization", `Bearer ${TOKEN}x`).expect(401);
    const res = await scrape().expect(200);
    expect(res.headers["content-type"]).toMatch(/^text\/plain/);
    expect(res.text).toContain("process_resident_memory_bytes");
  });

  it("labels requests by route pattern — never by raw IDs — and lumps unknown paths together", async () => {
    const { businessId, shopSlug, owner } = await ownerWithBusiness(monitored);
    await monitored.http().get(`/shops/${shopSlug}`).expect(200);
    await monitored.http().get(`/businesses/${businessId}`).set("Authorization", `Bearer ${owner.accessToken}`).expect(200);
    // Mounted under a pattern WITH a parameter: Express's req.baseUrl holds the real ID here.
    await monitored.http().get(`/businesses/${businessId}/products`).set("Authorization", `Bearer ${owner.accessToken}`).expect(200);
    await monitored.http().get("/wp-admin/setup.php").expect(404);

    const text = (await scrape().expect(200)).text;
    expect(text).toMatch(/http_requests_total\{method="GET",route="\/shops\/:shopSlug",status="2xx"\} 1/);
    expect(text).toMatch(/http_requests_total\{method="GET",route="\/businesses\/:businessId",status="2xx"\} 1/);
    expect(text).toMatch(/http_requests_total\{method="GET",route="\/businesses\/:businessId\/products",status="2xx"\} 1/);
    expect(text).toMatch(/http_requests_total\{method="GET",route="unmatched",status="4xx"\} 1/);
    expect(text).not.toContain(businessId);
    expect(text).not.toContain(shopSlug);
    expect(text).not.toContain("wp-admin");
  });

  it("exposes the backlogs that reveal a stuck worker or provider", async () => {
    await db.outboxEmail.create({
      data: { to: "a@example.com", subject: "s", html: "h", text: "t", createdAt: new Date(Date.now() - 600_000) },
    });
    const text = (await scrape().expect(200)).text;
    expect(text).toMatch(/^outbox_emails_pending 1$/m);
    expect(Number(/^outbox_oldest_pending_email_seconds (\d+)$/m.exec(text)![1])).toBeGreaterThanOrEqual(599);
    expect(text).toMatch(/^orders_overdue_for_confirmation 0$/m);
    expect(text).toMatch(/^orders_escalated 0$/m);
  });
});
