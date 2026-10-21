/**
 * Creates a complete demo shop through the public API (every business rule applies):
 * two stores and a warehouse, categories, products with options and stock, a promo code and a
 * trade price list. For staging and sales demos.
 *
 *   npx tsx scripts/seed-demo.ts --api https://api.staging.example.com --email you@example.com --password '…' [--name "Huiles du Sahel"]
 *
 * The account must exist and have a verified email (sign up on the web app first).
 */
import { parseArgs } from "node:util";
import { createClient, type TokenStore } from "../src/index";

const { values } = parseArgs({
  options: { api: { type: "string" }, email: { type: "string" }, password: { type: "string" }, name: { type: "string", default: "Huiles du Sahel (démo)" } },
});
if (!values.api || !values.email || !values.password) {
  console.error("Usage: npx tsx scripts/seed-demo.ts --api <url> --email <owner email> --password <password> [--name <business name>]");
  process.exit(1);
}

let refreshToken: string | null = null;
const store: TokenStore = { get: async () => refreshToken, set: async (t) => void (refreshToken = t) };
const api = createClient({ baseUrl: values.api, platform: "mobile", tokenStore: store, headers: { "Accept-Language": "fr" } });

const STORES = [
  { type: "POINT_OF_SALE" as const, name: "Tunis Centre", code: "TUN", addressLine: "1 Avenue Habib Bourguiba", city: "Tunis", country: "TN", latitude: 36.8008, longitude: 10.1815, phone: "+216 71 000 001" },
  { type: "POINT_OF_SALE" as const, name: "La Marsa", code: "MRS", addressLine: "5 Rue de la Plage", city: "La Marsa", country: "TN", latitude: 36.8782, longitude: 10.3247, phone: "+216 71 000 002" },
  { type: "WAREHOUSE" as const, name: "Entrepôt Radès", code: "WH1", addressLine: "Zone industrielle", city: "Radès", country: "TN", latitude: 36.7681, longitude: 10.2753 },
];
const WEEK = { mon: [["08:00", "19:00"]], tue: [["08:00", "19:00"]], wed: [["08:00", "19:00"]], thu: [["08:00", "19:00"]], fri: [["08:00", "12:30"], ["14:30", "19:00"]], sat: [["08:00", "14:00"]] } as Record<string, [string, string][]>;

const CATALOG: { category: string; products: { name: string; description: string; variants: [string, string, number][] }[] }[] = [
  { category: "Huiles moteur", products: [
    { name: "Huile moteur 5W-30 synthétique", description: "Huile 100 % synthèse pour moteurs essence et diesel récents. Norme ACEA C3.", variants: [["1 L", "HM-530-1L", 45_000], ["4 L", "HM-530-4L", 165_000], ["5 L", "HM-530-5L", 190_000]] },
    { name: "Huile moteur 10W-40 semi-synthétique", description: "Pour moteurs essence et diesel, protection renforcée contre l'usure.", variants: [["1 L", "HM-1040-1L", 32_000], ["5 L", "HM-1040-5L", 139_000]] },
    { name: "Huile moteur 15W-40 diesel poids lourds", description: "Pour moteurs diesel de camions et engins.", variants: [["5 L", "HM-1540-5L", 120_000], ["20 L", "HM-1540-20L", 430_000]] },
  ] },
  { category: "Liquides", products: [
    { name: "Liquide de frein DOT 4", description: "Point d'ébullition élevé, compatible DOT 3.", variants: [["500 ml", "LF-DOT4-500", 18_000]] },
    { name: "Liquide de refroidissement G12", description: "Longue durée, prêt à l'emploi, protège jusqu'à −25 °C.", variants: [["1 L", "LR-G12-1L", 9_500], ["5 L", "LR-G12-5L", 32_000]] },
    { name: "Lave-glace été", description: "Nettoie les insectes et la poussière.", variants: [["5 L", "LG-ETE-5L", 12_000]] },
  ] },
  { category: "Entretien", products: [
    { name: "Filtre à huile universel", description: "Pour la plupart des citadines.", variants: [["Standard", "FH-UNI", 15_000]] },
    { name: "Balais d'essuie-glace 60 cm", description: "Silencieux, caoutchouc naturel. Vendus par paire.", variants: [["La paire", "BE-60", 29_900]] },
    { name: "Graisse multi-usage", description: "Graisse lithium pour roulements et articulations.", variants: [["400 g", "GR-MU-400", 14_500]] },
  ] },
];

async function main() {
  await api.auth.login({ email: values.email!, password: values.password! });
  const business = await api.businesses.create({ name: values.name!, currency: "TND", timezone: "Africa/Tunis" });
  const manage = api.business(business.id);
  console.log(`Business: ${business.name} → /shops/${business.slug}`);
  await manage.update({ deliveryFee: 7_000, freeDeliveryThreshold: 200_000, orderConfirmationMinutes: 15, legalName: `${values.name} SARL`, taxId: "1234567/A/M/000", legalAddress: "1 Avenue Habib Bourguiba, Tunis", vatRateBps: 1_900 });

  const locations = [];
  for (const store of STORES) locations.push(await manage.locations.create({ ...store, ...(store.type === "POINT_OF_SALE" ? { openingHours: WEEK, deliveryRadiusKm: 25 } : {}) }));
  console.log(`Locations: ${locations.map((l) => l.name).join(", ")}`);

  const variantIds: string[] = [];
  for (const group of CATALOG) {
    const category = await manage.categories.create({ name: group.category });
    for (const p of group.products) {
      const product = await manage.products.create({
        name: p.name,
        description: p.description,
        categoryId: category.id,
        variants: p.variants.map(([name, sku, price]) => ({ name, sku: `${sku}-${business.slug.slice(0, 6).toUpperCase()}`, price })),
      });
      await manage.products.update(product.id, { status: "ACTIVE" });
      variantIds.push(...product.variants.map((v) => v.id));
    }
  }
  console.log(`Products: ${CATALOG.flatMap((g) => g.products).length} (${variantIds.length} options)`);

  const [tunis, marsa, warehouse] = locations;
  await manage.stock.receive(warehouse!.id, { lines: variantIds.map((variantId) => ({ variantId, quantity: 500 })), reference: "STOCK-INITIAL" });
  for (const store of [tunis!, marsa!]) {
    await manage.transfers.create({ fromLocationId: warehouse!.id, toLocationId: store.id, lines: variantIds.map((variantId) => ({ variantId, quantity: 40 })), note: "Approvisionnement initial" }).then((t) => manage.transfers.receive(t.id));
  }
  console.log("Stock: 500 per option in the warehouse, 40 in each store");

  await manage.promotions.create({ code: "BIENVENUE10", kind: "PERCENT", value: 1_000, oncePerCustomer: true });
  const garages = await manage.priceLists.create({ name: "Garages", minOrderAmount: 300_000 });
  for (const variantId of variantIds.slice(0, 4)) {
    const product = (await manage.products.list({ limit: 50 })).items.flatMap((p) => p.variants).find((v) => v.id === variantId)!;
    await manage.priceLists.setTiers(garages.id, variantId, [
      { minQuantity: 1, unitPrice: Math.round(product.price.amount * 0.9) },
      { minQuantity: 10, unitPrice: Math.round(product.price.amount * 0.82) },
    ]);
  }
  console.log("Promo code BIENVENUE10 (−10 %), price list “Garages” (−10 % / −18 % from 10)");
  console.log(`Done. Dashboard: /dashboard/${business.id}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
