import { randomUUID } from "node:crypto";
import { createClient } from "@commerce/sdk";
import { expect, test } from "./fixtures";
import { db, PASSWORD, seed, signIn, uniqueEmail, verifyEmailOf } from "./support";

/** After the sale and around the shop: changing orders, returns, reports, the vehicle finder, addresses, contact. */

async function guestDelivery(quantity = 2) {
  const shop = createClient({ baseUrl: seed.apiUrl }).shop(seed.shop);
  const { items } = await shop.products({ q: "Brake" });
  return shop.checkout(
    {
      lines: [{ variantId: items[0]!.variants[0]!.id, quantity }],
      fulfilment: { type: "DELIVERY", address: "3 Rue de Rome", city: "Tunis", latitude: 36.801, longitude: 10.181 },
      contact: { name: "Returns Customer", phone: "+216 50 222 333" },
    },
    randomUUID(),
  );
}

test("staff change an order before delivery, then refund a return with a credit note", async ({ page }) => {
  const placed = await guestDelivery(2);
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/orders/${placed.order.id}`);

  await page.getByRole("button", { name: "Change items" }).click();
  const amend = page.getByRole("dialog");
  await amend.getByLabel("Quantity").fill("1");
  await amend.getByLabel("Reason").fill("Customer kept one bottle");
  await amend.getByRole("button", { name: "Save changes" }).click();
  await expect(amend).toBeHidden();
  await expect(page.locator("p", { hasText: "Customer kept one bottle" })).toBeVisible();
  await expect(page.getByText("1 ×", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Confirm order" }).click();
  await page.getByRole("button", { name: "Out for delivery" }).click();
  await page.getByRole("button", { name: "Delivered & paid" }).click();
  await expect(page.getByText("Completed").first()).toBeVisible();

  await page.getByRole("button", { name: "Return goods" }).click();
  const giveBack = page.getByRole("dialog");
  await giveBack.getByLabel("Returned").fill("1");
  await giveBack.getByLabel("Reason").fill("Seal was broken");
  await giveBack.getByRole("button", { name: "Issue credit note" }).click();
  const creditNote = page.getByText(/^AV-\d{4}-\d{6}$/).first();
  await expect(creditNote).toBeVisible();
  const number = (await creditNote.textContent())!;

  await page.getByRole("link", { name: "Invoices" }).first().click();
  await expect(page.getByRole("heading", { name: "Credit notes" })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(number) })).toContainText("Seal was broken");

  await page.getByRole("link", { name: "Reports" }).first().click();
  await expect(page.getByRole("heading", { name: "Sales report" })).toBeVisible();
  await expect(page.getByText("Refunds", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Best sellers" })).toBeVisible();
});

test("a reorder level raises a low-stock warning on the stock page", async ({ page }) => {
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/products`);
  await page.getByRole("link", { name: "Coolant G12" }).click();
  await page.getByRole("button", { name: "Edit" }).first().click();
  await page.getByRole("dialog").getByLabel("Reorder level (optional)").fill("100000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.goto(`/dashboard/${seed.businessId}/stock?location=${seed.locations.tunis}`);
  await expect(page.getByText(/at or below the reorder level/)).toBeVisible();
  await expect(page.getByText(/Coolant G12 — 5 L: [\d,]+ left \(reorder at 100000\)/)).toBeVisible();
});

test("the vehicle finder: a manager imports the list, a customer finds what fits", async ({ page, browser }) => {
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/products/vehicles`);
  await page.getByRole("button", { name: "Import CSV" }).click();
  const csv = "make,model,engine,year_from,year_to,sku,note\nPeugeot,208,1.6 HDi,2012,2019,OIL-530-5L,3.75 L every 15 000 km\nRenault,Clio IV,,2013,,BF-DOT4-500,\n";
  await page.getByRole("dialog").getByLabel("Import the vehicle list").setInputFiles({ name: "vehicles.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByText("2 rows for 2 vehicles")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Imported")).toBeVisible();

  const shopper = await (await browser.newContext({ locale: "en-US" })).newPage();
  await shopper.goto(`/shops/${seed.shop}`);
  await expect(shopper.getByText("Find what fits your vehicle")).toBeVisible();
  await shopper.getByLabel("Make").selectOption("Peugeot");
  await shopper.getByLabel("Model").selectOption("208");
  await shopper.getByLabel("Engine").selectOption("1.6 HDi");
  await shopper.getByLabel("Year").fill("2016");
  await shopper.getByRole("button", { name: "Show" }).click();
  await expect(shopper.getByRole("heading", { name: "Fits Peugeot 208 1.6 HDi 2016" })).toBeVisible();
  await expect(shopper.getByRole("link", { name: /Engine Oil 5W-30/ })).toContainText("3.75 L every 15 000 km");
  await expect(shopper.getByRole("link", { name: /Brake Fluid/ })).toHaveCount(0);
  await shopper.close();
});

test("a customer saves addresses and checkout starts from the default one", async ({ page, context }) => {
  const email = uniqueEmail("addresses");
  const client = createClient({ baseUrl: seed.apiUrl, platform: "mobile", tokenStore: { get: async () => null, set: async () => {} } });
  await client.auth.register({ email, password: PASSWORD, fullName: "Leila Addresses" });
  await verifyEmailOf(email);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 36.84, longitude: 10.2 });

  await signIn(page, email, PASSWORD, "/account/addresses");
  await page.getByRole("button", { name: "Add an address" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Garage");
  await dialog.getByLabel("Address").fill("Zone industrielle, lot 4");
  await dialog.getByLabel("City").fill("Ben Arous");
  await dialog.getByRole("button", { name: "Use my location" }).click();
  await expect(dialog.getByText("Location set ✓")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Zone industrielle, lot 4, Ben Arous")).toBeVisible();
  await expect(page.getByText("Default", { exact: true })).toBeVisible();

  await page.goto(`/shops/${seed.shop}/products/brake-fluid-dot-4`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.goto(`/shops/${seed.shop}/checkout`);
  await expect(page.getByLabel("Street address")).toHaveValue("Zone industrielle, lot 4");
  await expect(page.getByLabel("City")).toHaveValue("Ben Arous");
  await expect(page.getByLabel("Saved addresses")).toBeVisible();
});

test("a visitor writes to the shop; the team gets the message by email", async ({ page }) => {
  await page.goto(`/shops/${seed.shop}`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
  await page.getByLabel("Your name").fill("Karim Visitor");
  await page.getByLabel("Email").fill("karim.visitor@example.com");
  await page.getByLabel("Message").fill("Do you deliver to Sousse on Saturdays?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Message sent")).toBeVisible();

  const { rows } = await db.query<{ subject: string }>(
    `SELECT subject FROM outbox_emails WHERE "to" = $1 AND subject LIKE '%Karim Visitor%' ORDER BY created_at DESC LIMIT 1`,
    [seed.ownerEmail],
  );
  expect(rows[0]?.subject).toContain("Karim Visitor");
});

test("search engines find every shop and product; visitors browse the shop directory", async ({ page, request }) => {
  const index = await (await request.get("/sitemap.xml")).text();
  expect(index).toContain(`/shops/${seed.shop}/sitemap.xml`);
  const shopMap = await (await request.get(`/shops/${seed.shop}/sitemap.xml`)).text();
  expect(shopMap).toContain(`/shops/${seed.shop}/products/brake-fluid-dot-4`);
  expect(await (await request.get("/robots.txt")).text()).toMatch(/Sitemap: .*\/sitemap\.xml/);

  await page.goto("/");
  await page.getByRole("link", { name: "Browse shops" }).click();
  await page.getByRole("searchbox", { name: "Search for a shop" }).fill("sahel");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Huiles du Sahel" }).click();
  await expect(page).toHaveURL(new RegExp(`/shops/${seed.shop}$`));
});

test.describe("the rest of the dashboard", () => {
  test("promo codes: create one, then disable it", async ({ page }) => {
    await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/promotions`);
    const code = `SPRING${Date.now().toString().slice(-4)}`;
    await page.getByRole("button", { name: "New promo code" }).click();
    await page.getByRole("dialog").getByLabel("Code").fill(code);
    await page.getByRole("dialog").getByLabel("Percentage (%)").fill("5");
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    const row = page.getByRole("row", { name: new RegExp(code) });
    await expect(row).toContainText("Active");
    await row.getByRole("button", { name: "Disable" }).click();
    await expect(row).toContainText("Disabled");
  });

  test("transfers: stock leaves one store and arrives at the other", async ({ page }) => {
    await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/stock/transfers`);
    await page.getByRole("button", { name: "New transfer" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("From").selectOption({ label: "Tunis Centre" });
    await dialog.getByLabel("To").selectOption({ label: "La Marsa" });
    await dialog.getByPlaceholder("Find a product…").fill("Coolant");
    await page.getByRole("button", { name: /Coolant G12 — 5 L/ }).click();
    await dialog.getByLabel("Quantity").fill("3");
    await dialog.getByRole("button", { name: "Send" }).click();
    const transfer = page.getByRole("listitem").filter({ hasText: "3 × 5 L (COOL-G12-5L)" }).first();
    await expect(transfer).toContainText("Tunis Centre");
    await expect(transfer).toContainText("On the way");
    await transfer.getByRole("button", { name: "Mark received" }).click();
    await page.getByLabel("Status").selectOption("RECEIVED");
    await expect(page.getByRole("listitem").filter({ hasText: "3 × 5 L (COOL-G12-5L)" }).first()).toContainText("Received");
  });

  test("platform administration: figures, a business and a person in detail, orders, emails and the audit trail", async ({ page }) => {
    const other = createClient({ baseUrl: seed.apiUrl, platform: "mobile", tokenStore: { get: async () => null, set: async () => {} } });
    const otherEmail = uniqueEmail("other-owner");
    await other.auth.register({ email: otherEmail, password: PASSWORD, fullName: "Other Owner" });
    await verifyEmailOf(otherEmail);
    const name = `Garage ${Date.now()}`;
    await other.businesses.create({ name, currency: "TND" });

    // A platform admin who belongs to no business: everything they do in a shop is support access.
    const adminEmail = uniqueEmail("platform-admin");
    await other.auth.register({ email: adminEmail, password: PASSWORD, fullName: "Platform Admin" });
    await verifyEmailOf(adminEmail);
    await db.query("UPDATE users SET platform_role = 'ADMIN' WHERE email = $1", [adminEmail]);
    {
      await signIn(page, adminEmail, PASSWORD, "/admin");
      await expect(page.getByRole("heading", { name: "Platform administration" })).toBeVisible();
      await expect(page.getByText("Active businesses")).toBeVisible();

      // A business: suspend, then restore — each with a reason.
      await page.getByRole("link", { name: "Businesses" }).first().click();
      await page.getByRole("searchbox", { name: "Search by name or address" }).fill(name);
      await page.getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
      await expect(page.getByRole("row", { name: /Other Owner/ })).toContainText("Owner");
      await page.getByRole("button", { name: "Suspend" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Test of the suspension");
      await page.getByRole("dialog").getByRole("button", { name: "Suspend" }).click();
      await expect(page.getByRole("heading", { name: new RegExp(name) })).toContainText("Suspended");
      await page.getByRole("button", { name: "Restore" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Checked, all good");
      await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
      await expect(page.getByRole("heading", { name: new RegExp(name) })).toContainText("Active");
      await expect(page.getByText("admin.business_restored")).toBeVisible();

      // A person: send a reset link and sign them out everywhere.
      await page.getByRole("row", { name: /Other Owner/ }).getByRole("link", { name: "Other Owner" }).click();
      await expect(page.getByText(otherEmail).first()).toBeVisible();
      await page.getByRole("button", { name: "Send a password reset" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Asked by phone");
      await page.getByRole("dialog").getByRole("button", { name: "Send a password reset" }).click();
      await expect(page.getByText(`A reset link was sent to ${otherEmail}.`)).toBeVisible();
      await page.getByRole("button", { name: "Sign out everywhere" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Lost phone");
      await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere" }).click();
      await expect(page.getByText("Signed out on every device.")).toBeVisible();
      await expect(page.getByText("admin.user_signed_out")).toBeVisible();
      await page.getByRole("button", { name: "Make admin" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Joins the support team");
      await page.getByRole("dialog").getByRole("button", { name: "Make admin" }).click();
      await expect(page.getByText("They are now a platform admin.")).toBeVisible();
      await page.getByRole("button", { name: "Remove admin rights" }).click();
      await page.getByRole("dialog").getByLabel("Reason").fill("Trial over");
      await page.getByRole("dialog").getByRole("button", { name: "Remove admin rights" }).click();
      await expect(page.getByText("Admin rights removed.")).toBeVisible();

      // Orders across the platform, read only; the email queue.
      const placed = await guestDelivery(1);
      await page.getByRole("link", { name: "Orders" }).first().click();
      await page.getByRole("searchbox", { name: "Order number, customer name or phone" }).fill(String(placed.order.number));
      await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
      await page.getByRole("link", { name: `#${placed.order.number}`, exact: true }).click();
      await expect(page.getByText("Platform view of the order.")).toBeVisible();
      // Support access: the admin handles the order in the business's own dashboard.
      await page.getByRole("link", { name: "Manage it in the business's dashboard (support access)" }).click();
      await expect(page.getByText(/Support access: you are acting in this business as a platform administrator/)).toBeVisible();
      await page.getByRole("button", { name: "Confirm order" }).click();
      await expect(page.getByText("Confirmed").first()).toBeVisible();
      await page.getByRole("link", { name: "Back to administration" }).click();
      await page.getByRole("link", { name: "Emails" }).first().click();
      await expect(page.getByRole("row", { name: new RegExp(otherEmail) }).first()).toBeVisible();
    }
  });
});

test("Arabic: the shop reads right to left, with Western digits in prices and counts", async ({ page }) => {
  await page.goto(`/shops/${seed.shop}/products/brake-fluid-dot-4`);
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("button", { name: "أضف إلى السلة" })).toBeVisible();
  await expect(page.getByText(/18\.000/).first()).toBeVisible(); // not ١٨٫٠٠٠
  await expect(page.getByText(/[٠-٩]/)).toHaveCount(0);

  await page.getByRole("button", { name: "Français" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});
