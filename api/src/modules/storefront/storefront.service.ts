import { NotFoundError } from "../../lib/errors.js";
import type { Page, PageQuery } from "../../lib/pagination.js";
import type { ProductWithDetails } from "../catalog/products/product.repository.js";
import { toCategoryDto, type CategoryDto } from "../catalog/categories/category.dto.js";
import type { CustomerRepository } from "../customers/customer.repository.js";
import type { PriceListRepository } from "../pricing/price-list.repository.js";
import type { PriceTier } from "../pricing/price-resolver.js";
import type { FitmentRepository } from "../fitments/fitment.repository.js";
import type { Shop, StorefrontRepository } from "./storefront.repository.js";
import { toPublicProductDto, type PublicProductDto } from "./storefront.dto.js";

export interface StorefrontQuery extends PageQuery {
  category?: string;
  q?: string;
  make?: string;
  model?: string;
  engine?: string;
  year?: number;
}

export type PricingMode = "RETAIL" | "WHOLESALE";

export class StorefrontService {
  constructor(
    private readonly storefront: StorefrontRepository,
    private readonly customers: CustomerRepository,
    private readonly priceLists: PriceListRepository,
    private readonly fitments: FitmentRepository,
  ) {}

  async listShops(query: { cursor?: string; limit: number; q?: string }) {
    const page = await this.storefront.listShops({ cursor: query.cursor, limit: query.limit }, query.q);
    return { items: page.items.map(({ name, slug }) => ({ name, slug })), nextCursor: page.nextCursor };
  }

  async getShop(slug: string): Promise<Shop> {
    const shop = await this.storefront.findShop(slug);
    if (!shop) throw new NotFoundError("Shop");
    return shop;
  }

  /** The vehicle picker, narrowed step by step. Lists only vehicles that a visible item fits. */
  async vehicles(shopSlug: string, query: { make?: string; model?: string }): Promise<{ makes: string[]; models: string[]; engines: string[] }> {
    const shop = await this.getShop(shopSlug);
    const [makes, models, engines] = await Promise.all([
      this.fitments.makes(shop.id),
      query.make ? this.fitments.models(shop.id, query.make) : [],
      query.make && query.model ? this.fitments.engines(shop.id, query.make, query.model) : [],
    ]);
    return { makes, models, engines };
  }

  async pickupLocations(shopSlug: string) {
    const shop = await this.getShop(shopSlug);
    if (!shop.pickupEnabled) return [];
    return (await this.storefront.pickupLocations(shop.id)).map((location) => ({
      id: location.id,
      name: location.name,
      address: location.addressLine,
      city: location.city,
      phone: location.phone,
      coordinates: { latitude: location.latitude!, longitude: location.longitude! },
    }));
  }

  async categories(shopSlug: string): Promise<CategoryDto[]> {
    const shop = await this.getShop(shopSlug);
    return (await this.storefront.categories(shop.id)).map(toCategoryDto);
  }

  async products(
    shopSlug: string,
    query: StorefrontQuery,
    viewerUserId: string | null,
  ): Promise<Page<PublicProductDto> & { pricing: PricingMode }> {
    const shop = await this.getShop(shopSlug);
    const categoryIds = query.category ? await this.categoryWithChildren(shop.id, query.category) : undefined;
    // The vehicle finder: only products with an item that fits, each fitting item with its note.
    const fitting =
      query.make && query.model
        ? await this.fitments.fitting(shop.id, { make: query.make, model: query.model, engine: query.engine, year: query.year })
        : undefined;

    const page = await this.storefront.products(
      shop.id,
      { categoryIds, q: query.q, variantIds: fitting && [...fitting.keys()] },
      { cursor: query.cursor, limit: query.limit },
    );
    const { tiers, pricing } = await this.viewerTiers(shop.id, viewerUserId, page.items);
    const inStock = await this.storefront.inStockVariantIds(shop.id, variantIdsOf(page.items));

    return {
      items: page.items.map((product) => toPublicProductDto(product, shop.currency, tiers, inStock, fitting)),
      nextCursor: page.nextCursor,
      pricing,
    };
  }

  async product(
    shopSlug: string,
    productSlug: string,
    viewerUserId: string | null,
  ): Promise<{ product: PublicProductDto; pricing: PricingMode }> {
    const shop = await this.getShop(shopSlug);
    const product = await this.storefront.product(shop.id, productSlug);
    if (!product) throw new NotFoundError("Product");

    const { tiers, pricing } = await this.viewerTiers(shop.id, viewerUserId, [product]);
    const inStock = await this.storefront.inStockVariantIds(shop.id, variantIdsOf([product]));
    return { product: toPublicProductDto(product, shop.currency, tiers, inStock), pricing };
  }

  /** Filtering by a root category also shows products in its subcategories. Unknown slug → 404. */
  private async categoryWithChildren(businessId: string, slug: string): Promise<string[]> {
    const categories = await this.storefront.categories(businessId);
    const selected = categories.find((category) => category.slug === slug);
    if (!selected) throw new NotFoundError("Category");
    return [selected.id, ...categories.filter((category) => category.parentId === selected.id).map((c) => c.id)];
  }

  /** Loads the viewer's negotiated tiers for these products in one query; retail viewers get none. */
  private async viewerTiers(
    businessId: string,
    viewerUserId: string | null,
    products: ProductWithDetails[],
  ): Promise<{ tiers: Map<string, PriceTier[]>; pricing: PricingMode }> {
    const priceListId = viewerUserId ? await this.customers.activePriceListId(businessId, viewerUserId) : null;
    if (!priceListId) return { tiers: new Map(), pricing: "RETAIL" };

    const tiers = await this.priceLists.tiersForVariants(businessId, priceListId, variantIdsOf(products));
    return { tiers, pricing: "WHOLESALE" };
  }
}

function variantIdsOf(products: ProductWithDetails[]): string[] {
  return products.flatMap((product) => product.variants.map((variant) => variant.id));
}
