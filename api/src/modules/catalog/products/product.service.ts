
import type { MembershipContext } from "../../../http/types.js";
import { BusinessRuleError, ConflictError, NotFoundError, ValidationError } from "../../../lib/errors.js";
import { mapPage, type Page } from "../../../lib/pagination.js";
import { slugify, uniqueSlug } from "../../../lib/slug.js";
import type { TransactionRunner } from "../../../lib/transaction.js";
import type { CategoryRepository } from "../categories/category.repository.js";
import type { ImageData, ProductRepository } from "./product.repository.js";
import type { VariantRepository } from "./variant.repository.js";
import type { UploadRepository } from "../../media/upload.repository.js";
import { toProductDto, toVariantDto, type ProductDto, type VariantDto } from "./product.dto.js";
import type {
  CreateProductInput,
  CreateVariantInput,
  ListProductsQuery,
  UpdateProductInput,
  UpdateVariantInput,
} from "./product.schemas.js";

export interface ProductRepos {
  products: ProductRepository;
  variants: VariantRepository;
  categories: CategoryRepository;
  uploads: UploadRepository;
}

/**
 * Invariants owned by this service:
 * - An ACTIVE product always has at least one ACTIVE variant (checked under a row lock).
 * - SKUs are unique per business; slugs are unique per business.
 * - compareAtPrice, when set, is above price.
 * - Only DRAFT products can be deleted; everything else is archived so history stays intact.
 */
export class ProductService {
  constructor(
    private readonly repos: ProductRepos,
    private readonly transaction: TransactionRunner<ProductRepos>,
  ) {}

  async list(tenant: MembershipContext, query: ListProductsQuery): Promise<Page<ProductDto>> {
    const { cursor, limit, ...filters } = query;
    const page = await this.repos.products.list(tenant.businessId, filters, { cursor, limit });
    return mapPage(page, (product) => toProductDto(product, tenant.currency));
  }

  async get(tenant: MembershipContext, productId: string): Promise<ProductDto> {
    return toProductDto(await this.findOrThrow(tenant.businessId, productId), tenant.currency);
  }

  async create(tenant: MembershipContext, input: CreateProductInput): Promise<ProductDto> {
    const { businessId } = tenant;
    const variants = input.variants ?? [];
    this.assertNoDuplicateSkus(variants.map((variant) => variant.sku));
    variants.forEach((variant) => this.assertCompareAtAbovePrice(variant.price, variant.compareAtPrice ?? null));
    if (input.categoryId) await this.assertCategoryExists(businessId, input.categoryId);
    for (const variant of variants) await this.assertSkuFree(businessId, variant.sku);

    const slug = input.slug
      ? await this.assertSlugFree(businessId, input.slug)
      : await uniqueSlug(slugify(input.name, "product"), (candidate) => this.repos.products.slugExists(businessId, candidate));

    const productId = await this.transaction(async ({ products, variants: variantRepo }) => {
      const product = await products.create(businessId, {
        name: input.name,
        slug,
        description: input.description ?? "",
        categoryId: input.categoryId ?? null,
        vatRateBps: input.vatRateBps ?? null,
        status: "DRAFT",
      });
      for (const [index, variant] of variants.entries()) {
        await variantRepo.create(businessId, product.id, this.newVariantData(variant, index));
      }
      return product.id;
    });

    return this.get(tenant, productId);
  }

  async update(tenant: MembershipContext, productId: string, input: UpdateProductInput): Promise<ProductDto> {
    const { businessId } = tenant;
    if (input.categoryId) await this.assertCategoryExists(businessId, input.categoryId);
    if (input.slug) await this.assertSlugFree(businessId, input.slug, productId);

    await this.transaction(async ({ products, variants }) => {
      const status = await products.lock(businessId, productId);
      if (!status) throw new NotFoundError("Product");
      if (input.status === "ACTIVE" && status !== "ACTIVE") await this.assertPublishable(variants, businessId, productId);
      await products.update(businessId, productId, input);
    });

    return this.get(tenant, productId);
  }

  async delete(tenant: MembershipContext, productId: string): Promise<void> {
    await this.transaction(async ({ products }) => {
      const status = await products.lock(tenant.businessId, productId);
      if (!status) throw new NotFoundError("Product");
      if (status !== "DRAFT") {
        throw new BusinessRuleError("Only draft products can be deleted; archive it instead", "PRODUCT_NOT_DRAFT");
      }
      await products.delete(tenant.businessId, productId);
    });
  }

  /**
   * Images must be READY uploads of this business. They are locked while attached, so the
   * cleanup job cannot delete one in between.
   */
  async replaceImages(tenant: MembershipContext, productId: string, images: ImageData[]): Promise<ProductDto> {
    await this.transaction(async ({ products, uploads }) => {
      if (!(await products.lock(tenant.businessId, productId))) throw new NotFoundError("Product");
      const wanted = images.map((image) => image.uploadId);
      const ready = new Set(await uploads.lockReadyForAttach(tenant.businessId, wanted));
      const notReady = wanted.filter((id) => !ready.has(id));
      if (notReady.length > 0) {
        throw new BusinessRuleError("Some images are not finished uploads of this business", "UPLOAD_NOT_READY", {
          uploadIds: notReady,
        });
      }
      await products.replaceImages(tenant.businessId, productId, images);
    });
    return this.get(tenant, productId);
  }

  // ─────────────── Variants ───────────────

  async addVariant(tenant: MembershipContext, productId: string, input: CreateVariantInput): Promise<VariantDto> {
    const { businessId } = tenant;
    this.assertCompareAtAbovePrice(input.price, input.compareAtPrice ?? null);
    await this.assertSkuFree(businessId, input.sku);

    const variant = await this.transaction(async ({ products, variants }) => {
      if (!(await products.lock(businessId, productId))) throw new NotFoundError("Product");
      return variants.create(businessId, productId, this.newVariantData(input, input.position ?? 0));
    });
    return toVariantDto(variant, tenant.currency);
  }

  async updateVariant(
    tenant: MembershipContext,
    productId: string,
    variantId: string,
    input: UpdateVariantInput,
  ): Promise<VariantDto> {
    const { businessId } = tenant;
    if (input.sku) await this.assertSkuFree(businessId, input.sku, variantId);

    const variant = await this.transaction(async ({ products, variants }) => {
      const productStatus = await products.lock(businessId, productId);
      const current = await variants.findById(businessId, variantId);
      if (!productStatus || !current || current.productId !== productId) throw new NotFoundError("Variant");

      this.assertCompareAtAbovePrice(
        input.price ?? current.price,
        input.compareAtPrice === undefined ? current.compareAtPrice : input.compareAtPrice,
      );

      const archiving = input.status === "ARCHIVED" && current.status === "ACTIVE";
      if (archiving && productStatus === "ACTIVE" && (await variants.countActive(businessId, productId)) <= 1) {
        throw new BusinessRuleError(
          "This is the last active variant of a published product; unpublish the product first",
          "LAST_ACTIVE_VARIANT",
        );
      }
      return variants.update(businessId, variantId, input);
    });
    return toVariantDto(variant, tenant.currency);
  }

  // ─────────────── Rules ───────────────

  private newVariantData(input: CreateVariantInput, position: number) {
    return {
      sku: input.sku,
      name: input.name,
      options: input.options ?? {},
      price: input.price,
      compareAtPrice: input.compareAtPrice ?? null,
      status: "ACTIVE" as const,
      position: input.position ?? position,
      minOrderQuantity: input.minOrderQuantity ?? 1,
      reorderLevel: input.reorderLevel ?? null,
    };
  }

  private async findOrThrow(businessId: string, productId: string) {
    const product = await this.repos.products.findById(businessId, productId);
    if (!product) throw new NotFoundError("Product");
    return product;
  }

  private async assertPublishable(variants: VariantRepository, businessId: string, productId: string): Promise<void> {
    if ((await variants.countActive(businessId, productId)) === 0) {
      throw new BusinessRuleError("Add at least one active variant before publishing", "NO_ACTIVE_VARIANT");
    }
  }

  private assertCompareAtAbovePrice(price: number, compareAtPrice: number | null): void {
    if (compareAtPrice !== null && compareAtPrice <= price) {
      throw new ValidationError([{ path: "compareAtPrice", message: "compareAtPrice must be greater than price" }]);
    }
  }

  private assertNoDuplicateSkus(skus: string[]): void {
    if (new Set(skus).size !== skus.length) {
      throw new ValidationError([{ path: "variants", message: "Variant SKUs must be unique" }]);
    }
  }

  private async assertSkuFree(businessId: string, sku: string, exceptId?: string): Promise<void> {
    if (await this.repos.variants.skuExists(businessId, sku, exceptId)) {
      throw new ConflictError(`SKU ${sku} is already used`, "SKU_TAKEN");
    }
  }

  private async assertSlugFree(businessId: string, slug: string, exceptId?: string): Promise<string> {
    if (await this.repos.products.slugExists(businessId, slug, exceptId)) {
      throw new ConflictError("Slug is already used by another product", "SLUG_TAKEN");
    }
    return slug;
  }

  private async assertCategoryExists(businessId: string, categoryId: string): Promise<void> {
    if (!(await this.repos.categories.findById(businessId, categoryId))) throw new NotFoundError("Category");
  }
}

