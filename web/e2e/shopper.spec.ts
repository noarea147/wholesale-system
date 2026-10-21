import { expect, test } from "./fixtures";
import { emailedToken, PASSWORD, seed, uniqueEmail } from "./support";

test.describe("shopping as a guest", () => {
  test("browses, searches, picks an option, applies a promo code and orders for pickup", async ({ page }) => {
    await page.goto(`/shops/${seed.shop}`);
    await expect(page.getByRole("link", { name: "Huiles du Sahel" })).toBeVisible();
    for (const name of ["Engine Oil 5W-30", "Brake Fluid DOT 4", "Coolant G12"]) {
      await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();
    }

    await page.getByRole("search").first().getByRole("searchbox").fill("brake");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Results for “brake”")).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Brake Fluid DOT 4"]);

    await page.goto(`/shops/${seed.shop}`);
    await page.getByRole("link", { name: /Engine Oil 5W-30/ }).click();
    await expect(page.getByRole("heading", { name: "Engine Oil 5W-30" })).toBeVisible();
    await page.getByRole("button", { name: "5 L" }).click();
    await page.getByLabel("Quantity").fill("2");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByText("Added to your cart.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Cart, 2 items/ })).toBeVisible();

    await page.getByRole("link", { name: "View cart" }).click();
    await expect(page).toHaveTitle(/^Your cart · Huiles du Sahel/);
    await expect(page.getByRole("link", { name: "Engine Oil 5W-30" })).toBeVisible();
    await page.getByRole("link", { name: "Checkout" }).click();

    await page.getByRole("button", { name: /Pickup in store/ }).click();
    await page.getByLabel(/La Marsa/).check();
    await page.getByLabel("Name").fill("Amira Guest");
    await page.getByLabel("Phone").fill("+216 20 123 456");
    await expect(page.getByText("Pick up at La Marsa")).toBeVisible();
    const totalRow = page.locator("dl > div").filter({ hasText: /^Total/ });
    await expect(totalRow).toContainText("TND 380.000");

    await page.getByLabel("Promo code").fill("welcome10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Discount (WELCOME10)")).toBeVisible();
    await expect(totalRow).toContainText("TND 342.000");

    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByText("Thank you, your order is placed!")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Order #\d+/ })).toBeVisible();
    await expect(page.getByText("Received").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Cart/ })).not.toContainText(/\d/);

    // The guest changes their mind.
    await page.getByRole("button", { name: "Cancel order" }).click();
    await page.getByLabel(/Why\?/).fill("Ordered by mistake");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
    await expect(page.getByText("Ordered by mistake")).toBeVisible();
  });

  test("orders delivery to their phone's location", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 36.84, longitude: 10.2 });
    await page.goto(`/shops/${seed.shop}/products/brake-fluid-dot-4`);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.goto(`/shops/${seed.shop}/checkout`);

    await page.getByLabel("Street address").fill("12 Rue de Marseille");
    await page.getByLabel("City").fill("Tunis");
    await page.getByRole("button", { name: "Use my location" }).click();
    await expect(page.getByText("Location set ✓")).toBeVisible();
    await page.getByLabel("Name").fill("Karim");
    await page.getByLabel("Phone").fill("+216 22 333 444");
    await expect(page.getByText(/Prepared by our .* store\./)).toBeVisible();

    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByText("Thank you, your order is placed!")).toBeVisible();
    await expect(page.getByText("12 Rue de Marseille, Tunis")).toBeVisible();
  });
});

test.describe("accounts", () => {
  test("registers, verifies the email from the link, and sees their order history", async ({ page }) => {
    const email = uniqueEmail("buyer");
    await page.goto("/register?next=/account");
    await page.getByLabel("Full name").fill("Leila Buyer");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create your account" }).click();
    await expect(page.getByText("Please verify your email")).toBeVisible();

    await page.goto(`/verify-email?token=${await emailedToken(email, "/verify-email")}`);
    await expect(page.getByText("Your email is verified.")).toBeVisible();
    await page.getByRole("link", { name: "Go to my account" }).click();
    await expect(page.getByText("Please verify your email")).toHaveCount(0);

    await page.getByRole("link", { name: "Orders" }).click();
    await expect(page.getByText("You have no orders yet.")).toBeVisible();
  });

  test("explains a wrong password, and sends visitors back where they were after signing in", async ({ page }) => {
    await page.goto("/account/orders");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders/);
    await page.getByLabel("Email").fill(seed.ownerEmail);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);
  });

  test("never redirects off the site after signing in", async ({ page }) => {
    await page.goto("/login?next=//evil.example/steal");
    await page.getByLabel("Email").fill(seed.ownerEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/localhost:3210\/account$/);
  });
});

test.describe("languages", () => {
  test.use({ locale: "fr-FR" });
  test("speaks French to French browsers and switches on request", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vendez en ligne et en magasin, depuis un seul endroit");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sell online and in your stores, from one place");
  });
});

test("@phone the shop works on a phone", async ({ page }) => {
  await page.goto(`/shops/${seed.shop}`);
  await page.getByRole("link", { name: /Coolant G12/ }).click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "View cart" }).click();
  await expect(page.getByRole("link", { name: "Coolant G12" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, "no sideways scrolling").toBe(false);
});

test("legal pages name the operator and are linked from the shop", async ({ page }) => {
  await page.goto(`/shops/${seed.shop}`);
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await expect(page.getByText("No advertising or tracking cookies")).toBeVisible();
  await page.goto("/legal/terms");
  await expect(page.getByRole("heading", { name: "Terms of use" })).toBeVisible();
  await expect(page.getByText(/Each shop is the seller/)).toBeVisible();
});
