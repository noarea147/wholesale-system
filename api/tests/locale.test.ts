import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, ownerWithBusiness, PASSWORD, resetDatabase, uniqueEmail } from "./helpers.js";

/** People are written to in their own language: emails and notifications follow the recipient. */

const testApp = buildTestApp(); // tests run with DEFAULT_LOCALE=en
const { http, mailer } = testApp;
const french = { "Accept-Language": "fr-TN,fr;q=0.9,en;q=0.8" };
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("an account's language", () => {
  it("comes from the browser at sign-up, else the platform default, and can be changed", async () => {
    const fr = await http().post("/auth/register").set(french).set("X-Client-Type", "mobile").send({ email: uniqueEmail(), password: PASSWORD, fullName: "Leïla" }).expect(201);
    expect(fr.body.data.user.locale).toBe("fr");
    expect(mailer.sent.at(-1)!.subject).toBe("Confirmez votre adresse e-mail");
    expect(mailer.sent.at(-1)!.html).toContain('lang="fr"');

    const email = uniqueEmail();
    const none = await http().post("/auth/register").set("X-Client-Type", "mobile").send({ email, password: PASSWORD, fullName: "Sam" }).expect(201);
    expect(none.body.data.user.locale).toBe("en");
    expect(mailer.sent.at(-1)!.subject).toBe("Confirm your email address");

    // Switching language in the profile changes what the account receives from then on.
    await http().patch("/users/me").set(bearer(none.body.data.accessToken)).send({ locale: "fr" }).expect(200);
    await http().post("/auth/password/forgot").send({ email }).expect(202);
    await expect.poll(() => mailer.sent.find((m) => m.to === email && m.subject.startsWith("Réinitialisez"))).toBeTruthy();

    await http().patch("/users/me").set(bearer(none.body.data.accessToken)).send({ locale: "de" }).expect(400);
  });
});

describe("orders", () => {
  it("guests hear in the language they ordered in; each staff member in their own", async () => {
    const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp); // owner signed up in English
    const auth = bearer(owner.accessToken);
    const base = `/businesses/${businessId}`;
    const staffEmail = uniqueEmail("staff");
    const registered = await http().post("/auth/register").set(french).set("X-Client-Type", "mobile").send({ email: staffEmail, password: PASSWORD, fullName: "Nour" }).expect(201);
    const staff = { userId: registered.body.data.user.id as string, email: staffEmail, accessToken: registered.body.data.accessToken as string };
    await addMember(testApp, auth, businessId, staff, "STAFF");

    const location = (
      await http().post(`${base}/locations`).set(auth).send({ type: "POINT_OF_SALE", name: "Tunis", code: "TUN", addressLine: "Rue 1", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18 }).expect(201)
    ).body.data;
    await http().put(`${base}/locations/${location.id}/members`).set(auth).send({ userIds: [staff.userId] }).expect(200);
    const product = (await http().post(`${base}/products`).set(auth).send({ name: "Oil", variants: [{ sku: "OIL", name: "1 L", price: 45_000 }] }).expect(201)).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
    await http().post(`${base}/locations/${location.id}/stock/receipts`).set(auth).send({ lines: [{ variantId: product.variants[0].id, quantity: 5 }] }).expect(204);

    const placed = await http()
      .post(`/shops/${shopSlug}/checkout`)
      .set(french)
      .set("Idempotency-Key", randomUUID())
      .send({
        lines: [{ variantId: product.variants[0].id, quantity: 2 }],
        fulfilment: { type: "PICKUP", locationId: location.id },
        contact: { name: "Amira", phone: "+216 20 000 000", email: "amira@example.com" },
      })
      .expect(201);
    const orderId = placed.body.data.order.id;

    const confirmation = mailer.sent.find((m) => m.to === "amira@example.com")!;
    expect(confirmation.subject).toMatch(/commande n° \d+ reçue/);
    expect(confirmation.text).toMatch(/90,000\sTND/); // French number format
    expect(confirmation.text).toContain("Vous payez au retrait");

    const notifications = await db.notification.findMany({ where: { data: { path: ["orderId"], equals: orderId } } });
    const byUser = new Map(notifications.map((n) => [n.userId, n.title]));
    expect(byUser.get(owner.userId)).toMatch(/^New order #\d+$/);
    expect(byUser.get(staff.userId)).toMatch(/^Nouvelle commande n° \d+$/);

    // The shop (in English) confirms: the guest is still written to in French.
    await http().post(`${base}/orders/${orderId}/confirm`).set(auth).send({}).expect(200);
    await expect.poll(() => mailer.sent.filter((m) => m.to === "amira@example.com").length).toBe(2);
    expect(mailer.sent.filter((m) => m.to === "amira@example.com").at(-1)!.subject).toContain("a été confirmée");
  });
});

describe("order routing messages", () => {
  it("reach a French-speaking owner in French, recorded in the business's language", async () => {
    const owner = await http().post("/auth/register").set(french).set("X-Client-Type", "mobile").send({ email: uniqueEmail("owner"), password: PASSWORD, fullName: "Hédi" }).expect(201);
    await db.user.update({ where: { id: owner.body.data.user.id }, data: { emailVerifiedAt: new Date() } });
    const auth = bearer(owner.body.data.accessToken);
    const business = (await http().post("/businesses").set(french).set(auth).send({ name: "Boutique Hédi", currency: "TND" }).expect(201)).body.data;
    expect(business.invoicing.locale).toBe("fr");
    const base = `/businesses/${business.id}`;
    // Opening hours with no open day: nobody can confirm in time, so the order is escalated at once.
    const location = (
      await http().post(`${base}/locations`).set(auth).send({ type: "POINT_OF_SALE", name: "Sfax", code: "SFX", addressLine: "Rue 1", city: "Sfax", country: "TN", latitude: 34.74, longitude: 10.76, openingHours: {} }).expect(201)
    ).body.data;
    const product = (await http().post(`${base}/products`).set(auth).send({ name: "Huile", variants: [{ sku: "H1", name: "1 L", price: 10_000 }] }).expect(201)).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
    await http().post(`${base}/locations/${location.id}/stock/receipts`).set(auth).send({ lines: [{ variantId: product.variants[0].id, quantity: 3 }] }).expect(204);
    await http()
      .post(`/shops/${business.slug}/checkout`)
      .set("Idempotency-Key", randomUUID())
      .send({ lines: [{ variantId: product.variants[0].id, quantity: 1 }], fulfilment: { type: "PICKUP", locationId: location.id }, contact: { name: "Client", phone: "+216 20 000 000" } })
      .expect(201);

    const escalation = await db.notification.findFirstOrThrow({ where: { userId: owner.body.data.user.id, type: "ORDER_ESCALATED" } });
    expect(escalation.title).toMatch(/demande votre attention/);
    expect(escalation.body).toBe("Sfax n'a pas d'horaires pour la confirmer");
  });
});

describe("Arabic", () => {
  it("writes right to left with Latin digits; documents stay in French", async () => {
    const arabic = { "Accept-Language": "ar-TN,ar;q=0.9" };
    const registered = await http().post("/auth/register").set(arabic).set("X-Client-Type", "mobile").send({ email: uniqueEmail(), password: PASSWORD, fullName: "سامي" }).expect(201);
    expect(registered.body.data.user.locale).toBe("ar");
    const welcome = mailer.sent.at(-1)!;
    expect(welcome.subject).toBe("أكّد عنوان بريدك الإلكتروني");
    expect(welcome.html).toContain('lang="ar" dir="rtl"');
    expect(welcome.text).toContain("مرحبًا سامي،");

    await db.user.update({ where: { id: registered.body.data.user.id }, data: { emailVerifiedAt: new Date() } });
    const auth = bearer(registered.body.data.accessToken);
    const business = (await http().post("/businesses").set(arabic).set(auth).send({ name: "متجر سامي", currency: "TND" }).expect(201)).body.data;
    expect(business.invoicing.locale).toBe("fr"); // invoices are printed left to right
    await http().patch(`/businesses/${business.id}`).set(auth).send({ locale: "ar" }).expect(400);

    const { formatMoneyIn } = await import("../src/lib/money.js");
    expect(formatMoneyIn("ar", 45_000, "TND")).toMatch(/45[.,٫]000/); // never Arabic-Indic digits
  });
});
