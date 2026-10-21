import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, ownerWithBusiness, registerVerifiedUser, resetDatabase } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("contacting a shop", () => {
  it("reaches the owners and managers (not staff), with replies going to the customer — and never emails the visitor", async () => {
    const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    const manager = await registerVerifiedUser(testApp);
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, auth, businessId, manager, "MANAGER");
    await addMember(testApp, auth, businessId, staff, "STAFF");
    mailer.sent.length = 0;

    await http()
      .post(`/shops/${shopSlug}/contact`)
      .send({ name: "Amira", email: "amira@example.com", orderNumber: 12, message: "Hello <script>alert(1)</script>\nIs my order on its way?" })
      .expect(202);

    expect(mailer.sent.map((m) => m.to).sort()).toEqual([manager.email, owner.email].sort());
    const email = mailer.sent[0]!;
    expect(email.replyTo).toBe("amira@example.com");
    expect(email.subject).toContain("message from Amira");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).not.toContain("<script>");
    expect(email.text).toContain("About order #12");
    expect(mailer.sent.some((m) => m.to === "amira@example.com")).toBe(false);
    // Personal data leaves the outbox once sent.
    expect(await db.outboxEmail.count({ where: { replyTo: { not: null } } })).toBe(0);
  });

  it("refuses header injection, short messages and unknown shops", async () => {
    const { shopSlug } = await ownerWithBusiness(testApp);
    await http().post(`/shops/${shopSlug}/contact`).send({ name: "A\r\nBcc: x@evil.com", email: "a@example.com", message: "Long enough message" }).expect(400);
    await http().post(`/shops/${shopSlug}/contact`).send({ name: "A", email: "a@example.com", message: "Hi" }).expect(400);
    await http().post("/shops/nope/contact").send({ name: "A", email: "a@example.com", message: "Long enough message" }).expect(404);
  });
});
