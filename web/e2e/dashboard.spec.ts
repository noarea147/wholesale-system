import { randomUUID } from "node:crypto";
import { createClient } from "@commerce/sdk";
import { expect, test } from "./fixtures";
import { emailedToken, PASSWORD, seed, signIn, uniqueEmail, verifyEmailOf } from "./support";

/** A guest order placed through the API, as the shop's web page would. */
async function guestOrder(fulfilment: "PICKUP" | "DELIVERY" = "DELIVERY") {
  const api = createClient({ baseUrl: seed.apiUrl });
  const shop = api.shop(seed.shop);
  const { items } = await shop.products({ q: "Brake" });
  const variantId = items[0]!.variants[0]!.id;
  return shop.checkout(
    {
      lines: [{ variantId, quantity: 2 }],
      fulfilment: fulfilment === "PICKUP" ? { type: "PICKUP", locationId: seed.locations.tunis } : { type: "DELIVERY", address: "3 Rue de Rome", city: "Tunis", latitude: 36.801, longitude: 10.181 },
      contact: { name: "Desk Test Customer", phone: "+216 50 111 222" },
    },
    randomUUID(),
  );
}

test.describe("order desk", () => {
  test("a new order appears live, and staff take it to delivered and invoiced", async ({ page }) => {
    await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/orders`);
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();

    const placed = await guestOrder("DELIVERY");
    // No reload: the realtime socket brings it.
    await expect(page.getByText(`New order #${placed.order.number}`)).toBeVisible({ timeout: 15_000 });
    const row = page.getByRole("link", { name: new RegExp(`^#${placed.order.number} `) });
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/orders/${placed.order.id}$`));
    await expect(page.getByText(/Confirm within \d+ min/)).toBeVisible();
    await expect(page.getByRole("link", { name: "+216 50 111 222" })).toHaveAttribute("href", "tel:+21650111222");
    await page.getByRole("button", { name: "Confirm order" }).click();
    await page.getByRole("button", { name: "Out for delivery" }).click();
    await page.getByRole("button", { name: "Delivered & paid" }).click();
    await expect(page.getByText("Completed").first()).toBeVisible();
    await expect(page.getByText("cash on delivery · paid", { exact: false })).toBeVisible();

    await page.getByRole("link", { name: "Invoices" }).first().click();
    await expect(page.getByRole("link", { name: `#${placed.order.number}`, exact: true })).toBeVisible();
  });

  test("a store passes on an order it cannot deliver; it moves to the next store", async ({ page }) => {
    const placed = await guestOrder("DELIVERY");
    await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/orders/${placed.order.id}`);
    const before = await page.locator("p").filter({ hasText: /Tunis Centre|La Marsa/ }).first().textContent();
    await page.getByRole("button", { name: "Pass to another store" }).click();
    await page.getByRole("dialog").getByLabel("Reason").fill("No driver this afternoon");
    await page.getByRole("dialog").getByRole("button", { name: "Pass to another store" }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/${seed.businessId}/orders$`));
    await page.goto(`/dashboard/${seed.businessId}/orders/${placed.order.id}`);
    await expect(page.getByText(/Rejected by .*: No driver this afternoon/)).toBeVisible();
    expect(await page.locator("p").filter({ hasText: /Tunis Centre|La Marsa/ }).first().textContent()).not.toBe(before);
  });
});

test("a manager creates, prices, stocks and publishes a product that customers can buy", async ({ page }) => {
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/products/new`);
  await page.getByLabel("Name").first().fill("Wiper Blades 60 cm");
  await page.getByLabel("Description").fill("Silent rubber blades.");
  await page.getByLabel("Option").fill("Pair");
  await page.getByLabel("Reference (SKU)").fill(`WIPER-${Date.now()}`);
  await page.getByLabel("Price").fill("29.900");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: /Wiper Blades 60 cm/ })).toBeVisible();
  await expect(page.getByText("Draft")).toBeVisible();

  await page.goto(`/dashboard/${seed.businessId}/stock?location=${seed.locations.tunis}`);
  await page.getByRole("button", { name: "Receive goods" }).click();
  await page.getByRole("dialog").getByPlaceholder("Find a product…").fill("Wiper");
  await page.getByRole("button", { name: /Wiper Blades 60 cm — Pair/ }).click();
  await page.getByRole("dialog").getByLabel("Quantity").fill("25");
  await page.getByRole("dialog").getByRole("button", { name: "Receive goods" }).click();
  await page.getByPlaceholder("Search by product or reference").fill("Wiper");
  await expect(page.getByRole("row", { name: /Wiper Blades 60 cm/ })).toContainText("25");

  await page.goto(`/dashboard/${seed.businessId}/products`);
  await page.getByRole("link", { name: "Wiper Blades 60 cm" }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published")).toBeVisible();

  await page.goto(`/shops/${seed.shop}?q=wiper`);
  await page.getByRole("link", { name: /Wiper Blades 60 cm/ }).click();
  await expect(page.getByText("TND 29.900")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeEnabled();
});

test("an invited staff member joins from the email and sees only their part of the business", async ({ page, browser }) => {
  const staffEmail = uniqueEmail("staff");
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/team`);
  await page.getByRole("button", { name: "Invite someone" }).click();
  await page.getByRole("dialog").getByLabel("Email").fill(staffEmail);
  await page.getByRole("dialog").getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(staffEmail)).toBeVisible();

  const staff = await (await browser.newContext({ locale: "en-US" })).newPage();
  await staff.goto(`/invitations/accept?token=${await emailedToken(staffEmail, "/invitations/accept")}`);
  await expect(staff.getByText("Huiles du Sahel invites you to join as Staff.")).toBeVisible();
  await staff.getByRole("main").getByRole("link", { name: "Create account" }).click();
  await staff.getByLabel("Full name").fill("Nour Staff");
  await staff.getByLabel("Email").fill(staffEmail);
  await staff.getByLabel("Password").fill(PASSWORD);
  await staff.getByRole("button", { name: "Create your account" }).click();
  await staff.getByRole("button", { name: "Join Huiles du Sahel" }).click();
  await expect(staff).toHaveURL(new RegExp(`/dashboard/${seed.businessId}/orders`));

  const nav = staff.getByRole("navigation").filter({ hasText: "Orders" }).last();
  await expect(nav.getByRole("link", { name: "Orders" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Price lists" })).toHaveCount(0);
  await staff.close();
});

test("a trade customer on a price list sees and pays their own prices", async ({ page, browser }) => {
  const buyerEmail = uniqueEmail("garage");
  const buyer = createClient({ baseUrl: seed.apiUrl, platform: "mobile", tokenStore: { get: async () => null, set: async () => {} } });
  await buyer.auth.register({ email: buyerEmail, password: PASSWORD, fullName: "Garage Ben Ali" });
  await verifyEmailOf(buyerEmail);

  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/price-lists`);
  await page.getByRole("button", { name: "New price list" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(`Garages ${Date.now()}`);
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByPlaceholder("Find a product…").fill("Coolant");
  await page.getByRole("button", { name: /Coolant G12 — 5 L/ }).click();
  await page.getByRole("dialog").getByLabel("Unit price").fill("27.000");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /5 L/ })).toContainText("TND 27.000");
  const priceListName = (await page.getByRole("heading", { level: 1 }).textContent())!;

  await page.goto(`/dashboard/${seed.businessId}/customers`);
  await page.getByRole("button", { name: "Add a customer" }).click();
  await page.getByRole("dialog").getByLabel("Email").fill(buyerEmail);
  await page.getByRole("dialog").getByLabel("Price list").selectOption({ label: priceListName });
  await page.getByRole("dialog").getByRole("button", { name: "Add a customer" }).click();
  await expect(page.getByText(buyerEmail)).toBeVisible();

  const garage = await (await browser.newContext({ locale: "en-US" })).newPage();
  await signIn(garage, buyerEmail, PASSWORD, `/shops/${seed.shop}/products/coolant-g12`);
  await expect(garage.getByText("TND 27.000").first()).toBeVisible();
  await expect(garage.getByText("Trade price")).toBeVisible();
  await garage.close();
});

test("settings: the delivery fee an owner sets is what customers see at checkout", async ({ page }) => {
  await signIn(page, seed.ownerEmail, PASSWORD, `/dashboard/${seed.businessId}/settings`);
  await page.getByLabel("Delivery fee").fill("9.500");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();

  await page.goto(`/shops/${seed.shop}/products/brake-fluid-dot-4`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.goto(`/shops/${seed.shop}/checkout`);
  await expect(page.getByRole("button", { name: /Delivery/ })).toContainText("TND 9.500");
});
