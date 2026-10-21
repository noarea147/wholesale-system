import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isApiError, type Client } from "../src/index";
import { addMember, db, emailedToken, mobileClient, PASSWORD, shopWithStock, signedInUser, uniqueEmail, webClient } from "./harness";

/** Running a business and an account through the SDK: the dashboard's and settings pages' calls. */

afterAll(() => db.end());

let owner: Client;
let setup: Awaited<ReturnType<typeof shopWithStock>>;

beforeAll(async () => {
  owner = (await signedInUser("owner")).client;
  setup = await shopWithStock(owner);
});

describe("business and team", () => {
  it("edits the business, invites a manager who accepts, changes roles and removes members", async () => {
    const { manage, business } = setup;
    expect((await owner.businesses.list()).map((b) => b.id)).toContain(business.id);
    expect(await manage.update({ name: "Huiles du Sahel" })).toMatchObject({ name: "Huiles du Sahel" });
    expect((await manage.get()).name).toBe("Huiles du Sahel");

    const inviteeEmail = uniqueEmail("manager");
    await manage.invitations.send({ email: inviteeEmail, role: "STAFF" });
    const spare = await manage.invitations.send({ email: uniqueEmail("spare"), role: "STAFF" });
    expect((await manage.invitations.list()).length).toBe(2);
    await manage.invitations.revoke(spare.id);

    const token = await emailedToken(inviteeEmail, "/invitations/accept");
    expect(await webClient().invitations.preview(token)).toMatchObject({ businessName: "Huiles du Sahel", role: "STAFF", email: inviteeEmail });
    const invitee = await signedInUser("x", mobileClient());
    const wrongPerson = await invitee.client.invitations.accept(token).catch((e: unknown) => e);
    expect(isApiError(wrongPerson)).toBe(true); // the invitation is for another email address

    const manager = mobileClient();
    const managerUser = await manager.auth.register({ email: inviteeEmail, password: PASSWORD, fullName: "New Manager" });
    expect((await manager.invitations.accept(token)).id).toBe(business.id);

    const members = await manage.members.list();
    expect(members.map((m) => m.email)).toContain(inviteeEmail);
    expect(await manage.members.changeRole(managerUser.id, "MANAGER")).toMatchObject({ role: "MANAGER" });
    // The new manager can now work in the business through their own client.
    expect((await manager.business(business.id).locations.list()).length).toBeGreaterThan(0);

    await manage.members.remove(managerUser.id);
    const gone = await manager.business(business.id).get().catch((e: unknown) => e);
    expect(isApiError(gone) && gone.status).toBe(404);

    const log = await manage.auditLog();
    expect(log.items.map((e) => e.action)).toEqual(expect.arrayContaining(["member.role_changed", "member.removed"]));
  });
});

describe("catalog", () => {
  it("manages categories, products, variants, images and the spreadsheet round trip", async () => {
    const { manage } = setup;
    const oils = await manage.categories.create({ name: "Oils" });
    const synthetic = await manage.categories.create({ name: "Synthetic", parentId: oils.id });
    expect(await manage.categories.update(synthetic.id, { name: "Fully synthetic" })).toMatchObject({ name: "Fully synthetic" });
    expect((await manage.categories.list()).map((c) => c.name).sort()).toEqual(["Fully synthetic", "Oils"]);

    const product = await manage.products.create({ name: "Brake Fluid DOT 4", categoryId: oils.id, variants: [{ sku: `BF-${randomUUID().slice(0, 6)}`, name: "500 ml", price: 18_000 }] });
    const big = await manage.products.addVariant(product.id, { sku: `BF-${randomUUID().slice(0, 6)}`, name: "1 L", price: 32_000 });
    expect(await manage.products.updateVariant(product.id, big.id, { price: 30_000 })).toMatchObject({ price: { amount: 30_000 } });
    expect(await manage.products.update(product.id, { status: "ACTIVE" })).toMatchObject({ status: "ACTIVE" });
    expect((await manage.products.setImages(product.id, [])).images).toEqual([]);
    expect((await manage.products.get(product.id)).variants).toHaveLength(2);
    expect((await manage.products.list({ q: "brake" })).items.map((p) => p.id)).toEqual([product.id]);

    const csv = await (await manage.catalogCsv.export()).text();
    expect(csv.split("\n")[0]).toContain("sku");
    expect(await manage.catalogCsv.import(csv, { dryRun: true })).toMatchObject({ dryRun: true, products: { created: 0 } });

    await manage.categories.delete(synthetic.id);
    // Sold products stay for order history: archive. Only drafts can be deleted.
    const refused = await manage.products.delete(product.id).catch((e: unknown) => e);
    expect(isApiError(refused) && refused.status).toBe(422);
    expect(await manage.products.update(product.id, { status: "ARCHIVED" })).toMatchObject({ status: "ARCHIVED" });
    const draft = await manage.products.create({ name: "Typo", variants: [{ sku: `TYPO-${randomUUID().slice(0, 6)}`, name: "x", price: 1_000 }] });
    await manage.products.delete(draft.id);
    const deleted = await manage.products.get(draft.id).catch((e: unknown) => e);
    expect(isApiError(deleted) && deleted.status).toBe(404);
  });

  it("explains that image uploads need a configured media provider", async () => {
    const error = await setup.manage.uploads.request({ purpose: "PRODUCT_IMAGE", contentType: "image/webp" }).catch((e: unknown) => e);
    expect(isApiError(error, "MEDIA_NOT_CONFIGURED")).toBe(true);
    const missing = await setup.manage.uploads.complete(randomUUID()).catch((e: unknown) => e);
    expect(isApiError(missing)).toBe(true);
  });
});

describe("locations and stock", () => {
  it("edits locations and staff, counts and moves stock between locations", async () => {
    const { manage, location, variants } = setup;
    const warehouse = await manage.locations.create({
      type: "WAREHOUSE",
      name: "Rades Warehouse",
      code: "WH1",
      addressLine: "Zone industrielle",
      city: "Rades",
      country: "TN",
      latitude: 36.77,
      longitude: 10.27,
    });
    expect(await manage.locations.update(location.id, { phone: "+216 71 100 100", openingHours: { mon: [["08:00", "18:00"]] } })).toMatchObject({
      openingHours: { mon: [["08:00", "18:00"]] },
    });
    expect((await manage.locations.get(location.id)).phone).toBe("+216 71 100 100");
    const staff = await addMember(manage, "STAFF");
    expect((await manage.locations.setMembers(location.id, [staff.user.id])).map((m) => m.id)).toEqual([staff.user.id]);
    expect((await manage.locations.members(location.id)).length).toBe(1);

    await manage.stock.receive(warehouse.id, { lines: [{ variantId: variants[0]!.id, quantity: 50 }], reference: "PO-1" });
    await manage.stock.adjust(location.id, { reason: "STOCK_COUNT", lines: [{ variantId: variants[0]!.id, countedQuantity: 98 }] });
    const shelf = await manage.stock.atLocation(location.id);
    expect(shelf.items.find((line) => line.variant.id === variants[0]!.id)).toMatchObject({ onHand: 98 });

    const transfer = await manage.transfers.create({ fromLocationId: warehouse.id, toLocationId: location.id, lines: [{ variantId: variants[0]!.id, quantity: 20 }] });
    expect((await manage.transfers.get(transfer.id)).status).toBe("IN_TRANSIT");
    expect((await manage.transfers.receive(transfer.id)).status).toBe("RECEIVED");
    const returned = await manage.transfers.create({ fromLocationId: warehouse.id, toLocationId: location.id, lines: [{ variantId: variants[0]!.id, quantity: 5 }] });
    expect((await manage.transfers.cancel(returned.id)).status).toBe("CANCELLED");
    expect((await manage.transfers.list({ status: "RECEIVED" })).items.map((t) => t.id)).toEqual([transfer.id]);

    const everywhere = await manage.stock.ofVariant(variants[0]!.id);
    expect(everywhere).toBeDefined();
    const movements = await manage.stock.movements({ variantId: variants[0]!.id, limit: 100 });
    expect(movements.items.map((m) => m.type)).toEqual(expect.arrayContaining(["RECEIPT", "ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "TRANSFER_RETURN"]));
  });
});

describe("account", () => {
  it("verifies the email from the emailed link (and can ask for it again)", async () => {
    const client = mobileClient();
    const email = uniqueEmail("verify");
    await client.auth.register({ email, password: PASSWORD, fullName: "Verify Me" });
    await client.auth.resendVerificationEmail();
    await client.auth.verifyEmail(await emailedToken(email, "/verify-email"));
    expect((await client.me.profile()).emailVerified).toBe(true);
  });

  it("updates the profile, phones for push, and changes the password", async () => {
    const { client } = await signedInUser("profile");
    expect(await client.me.updateProfile({ fullName: "Sami Trabelsi", phone: "+216 22 333 444" })).toMatchObject({ fullName: "Sami Trabelsi" });
    const device = { token: "ExponentPushToken[abcdefghijklmnop]", platform: "android" as const };
    await client.me.pushDevices.register(device);
    await client.me.pushDevices.remove(device.token);
    await client.auth.changePassword({ currentPassword: PASSWORD, newPassword: "a-new-long-password" });
    expect((await client.me.profile()).fullName).toBe("Sami Trabelsi"); // this session survives
  });

  it("resets a forgotten password from the emailed link", async () => {
    const { email } = await signedInUser("forgot");
    const visitor = mobileClient();
    await visitor.auth.forgotPassword(email);
    await visitor.auth.resetPassword({ token: await emailedToken(email, "/reset-password"), password: "reset-to-this-one" });
    await expect(visitor.auth.login({ email, password: "reset-to-this-one" })).resolves.toMatchObject({ email });
  });

  it("changes the email address after confirmation from the new address", async () => {
    const { client } = await signedInUser("moving");
    const newEmail = uniqueEmail("moved");
    await client.auth.requestEmailChange({ newEmail, password: PASSWORD });
    await client.auth.confirmEmailChange(await emailedToken(newEmail, "/confirm-email-change"));
    expect(client.session.signedIn).toBe(false);
    await expect(client.auth.login({ email: newEmail, password: PASSWORD })).resolves.toMatchObject({ email: newEmail });
  });

  it("signs out everywhere, and deletes the account", async () => {
    const store = (await signedInUser("everywhere")).client;
    await store.auth.logoutEverywhere();
    expect(store.session.signedIn).toBe(false);

    const { client, email } = await signedInUser("leaving");
    await client.me.deleteAccount(PASSWORD);
    expect(client.session.signedIn).toBe(false);
    await expect(client.auth.login({ email, password: PASSWORD })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });
});

describe("platform admin", () => {
  it("sees platform figures and suspends a business and a user", async () => {
    const admin = await signedInUser("admin");
    await db.query("UPDATE users SET platform_role = 'ADMIN' WHERE id = $1", [admin.user.id]);
    const notAdmin = await owner.admin.stats().catch((e: unknown) => e);
    expect(isApiError(notAdmin) && notAdmin.status).toBe(403);

    const stats = await admin.client.admin.stats();
    expect(stats.activeBusinesses).toBeGreaterThan(0);

    const businesses = await admin.client.admin.businesses.list({ q: "Sahel" });
    expect(businesses.items.map((b) => b.id)).toContain(setup.business.id);
    await admin.client.admin.businesses.setStatus(setup.business.id, { status: "SUSPENDED", reason: "Test of suspension" });
    const hidden = await webClient().shop(setup.shop).info().catch((e: unknown) => e);
    expect(isApiError(hidden) && hidden.status).toBe(404);
    await admin.client.admin.businesses.setStatus(setup.business.id, { status: "ACTIVE", reason: "Test over" });

    const target = await signedInUser("target");
    const users = await admin.client.admin.users.list({ q: target.email });
    expect(users.items.map((u) => u.id)).toEqual([target.user.id]);
    await admin.client.admin.users.setStatus(target.user.id, { status: "SUSPENDED", reason: "Test of suspension" });
    // Suspension ends their sessions at once, and they cannot sign in again.
    await expect(target.client.me.profile()).rejects.toMatchObject({ status: 401 });
    expect(target.client.session.signedIn).toBe(false);
    await expect(target.client.auth.login({ email: target.email, password: PASSWORD })).rejects.toMatchObject({ code: "ACCOUNT_SUSPENDED" });

    const audit = await admin.client.admin.auditLog({ businessId: setup.business.id });
    expect(audit.items.map((e) => e.action)).toEqual(expect.arrayContaining(["admin.business_suspended", "admin.business_restored"]));
  });

  it("opens details, helps a user, and follows orders and emails across the platform", async () => {
    const admin = await signedInUser("admin2");
    await db.query("UPDATE users SET platform_role = 'ADMIN' WHERE id = $1", [admin.user.id]);
    const console_ = admin.client.admin;

    expect((await console_.businesses.get(setup.business.id)).locations.length).toBeGreaterThan(0);
    // Support access: the admin manages the business without being a member.
    expect(await admin.client.business(setup.business.id).get()).toMatchObject({ myRole: "OWNER", supportAccess: true });

    const colleague = await signedInUser("colleague");
    await console_.users.setPlatformRole(colleague.user.id, { platformRole: "ADMIN", reason: "Joins support" });
    expect((await colleague.client.admin.stats()).activeUsers).toBeGreaterThan(0);
    await console_.users.setPlatformRole(colleague.user.id, { platformRole: "USER", reason: "Trial over" });
    const person = await signedInUser("helped");
    expect((await console_.users.get(person.user.id)).email).toBe(person.email);
    await console_.users.verifyEmail(person.user.id, "Checked by phone");
    await console_.users.sendPasswordReset(person.user.id, "Forgot it");
    await console_.users.signOutEverywhere(person.user.id, "Lost phone");
    await expect(person.client.me.profile()).rejects.toMatchObject({ status: 401 });

    const placed = await webClient().shop(setup.shop).checkout(
      { lines: [{ variantId: setup.variants[0]!.id, quantity: 1 }], fulfilment: { type: "PICKUP", locationId: setup.location.id }, contact: { name: "Console Check", phone: "+216 20 000 111" } },
      randomUUID(),
    );
    const found = await console_.orders.list({ q: "Console Check" });
    expect(found.items.map((o) => o.id)).toEqual([placed.order.id]);
    expect((await console_.orders.get(placed.order.id)).business.id).toBe(setup.business.id);

    // Here SMTP is unreachable on purpose: emails wait in the queue with the error, and can be retried.
    const waiting = await console_.emails.list({ q: person.email, status: "PENDING" });
    expect(waiting.items.length).toBeGreaterThan(0);
    await console_.emails.retry(waiting.items[0]!.id);
  });
});
