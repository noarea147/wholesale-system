import type { MembershipContext } from "../../../http/types.js";
import { BusinessRuleError } from "../../../lib/errors.js";
import type { TransactionRunner } from "../../../lib/transaction.js";
import type { AuditRepository } from "../../audit/audit.repository.js";
import type { CategoryRepository } from "../categories/category.repository.js";
import type { ProductRepository } from "../products/product.repository.js";
import type { VariantRepository } from "../products/variant.repository.js";
import { parseCatalogCsv, writeCatalogCsv, type CsvRowError, type ParsedProduct } from "./catalog-csv.js";

export interface CatalogCsvRepos {
  products: ProductRepository;
  variants: VariantRepository;
  categories: CategoryRepository;
  audit: AuditRepository;
}

export interface ImportSummary {
  dryRun: boolean;
  products: { created: number; updated: number };
  variants: { created: number; updated: number };
}

/**
 * Catalog spreadsheets. Import is all-or-nothing: the file is validated completely (format,
 * categories, SKU ownership) before anything is written, then applied in one transaction.
 * Rows only create or update; nothing is deleted (archive with variant_status / product_status).
 */
export class CatalogCsvService {
  constructor(
    private readonly repos: CatalogCsvRepos,
    private readonly transaction: TransactionRunner<CatalogCsvRepos>,
  ) {}

  async export(tenant: MembershipContext): Promise<string> {
    const products = await this.repos.products.exportAll(tenant.businessId);
    return writeCatalogCsv(
      products.map((product) => ({
        slug: product.slug,
        name: product.name,
        description: product.description,
        categorySlug: product.category?.slug ?? null,
        status: product.status,
        vatRateBps: product.vatRateBps,
        variants: product.variants.map((variant) => ({
          sku: variant.sku,
          name: variant.name,
          options: variant.options as Record<string, string>,
          price: variant.price,
          compareAtPrice: variant.compareAtPrice,
          minOrderQuantity: variant.minOrderQuantity,
          status: variant.status,
        })),
      })),
      tenant.currency,
    );
  }

  async import(tenant: MembershipContext, csv: string, options: { dryRun: boolean }): Promise<ImportSummary> {
    const { products, errors } = parseCatalogCsv(csv, tenant.currency);
    if (errors.length === 0) errors.push(...(await this.crossCheck(tenant.businessId, products)));
    if (errors.length > 0) throw invalid(errors);

    const summary = await this.plan(tenant.businessId, products, options.dryRun);
    if (options.dryRun) return summary;

    await this.transaction(async ({ products: productRepo, variants, categories, audit }) => {
      const categoryIds = new Map(
        (await categories.findBySlugs(tenant.businessId, unique(products.map((p) => p.categorySlug)))).map((c) => [c.slug, c.id]),
      );

      for (const parsed of products) {
        const existing = await productRepo.findBySlug(tenant.businessId, parsed.slug);
        const data = {
          name: parsed.name,
          description: parsed.description,
          categoryId: parsed.categorySlug ? categoryIds.get(parsed.categorySlug)! : null,
          vatRateBps: parsed.vatRateBps,
        };
        const product = existing
          ? await productRepo.update(tenant.businessId, existing.id, data)
          : await productRepo.create(tenant.businessId, { ...data, slug: parsed.slug, status: "DRAFT" });
        await productRepo.lock(tenant.businessId, product.id);

        const known = new Map((await variants.findBySkus(tenant.businessId, parsed.variants.map((v) => v.sku))).map((v) => [v.sku, v.id]));
        for (const [position, variant] of parsed.variants.entries()) {
          const variantData = {
            sku: variant.sku,
            name: variant.name,
            options: variant.options,
            price: variant.price,
            compareAtPrice: variant.compareAtPrice,
            minOrderQuantity: variant.minOrderQuantity,
            status: variant.status,
            position,
          };
          const id = known.get(variant.sku);
          if (id) await variants.update(tenant.businessId, id, variantData);
          else await variants.create(tenant.businessId, product.id, variantData);
        }

        // Same invariant as the product API: an ACTIVE product keeps at least one active variant.
        const status = parsed.status ?? existing?.status ?? "DRAFT";
        if (status === "ACTIVE" && (await variants.countActive(tenant.businessId, product.id)) === 0) {
          throw invalid([{ row: parsed.row, column: "product_status", message: `"${parsed.slug}" needs an active variant to be ACTIVE` }]);
        }
        await productRepo.update(tenant.businessId, product.id, { status });
      }

      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "catalog.imported",
        targetType: "catalog",
        data: { products: summary.products, variants: summary.variants },
      });
    });
    return summary;
  }

  /** Checks that need the database: categories exist, and a SKU never moves to another product. */
  private async crossCheck(businessId: string, products: ParsedProduct[]): Promise<CsvRowError[]> {
    const errors: CsvRowError[] = [];
    const wantedCategories = unique(products.map((p) => p.categorySlug));
    const found = new Set((await this.repos.categories.findBySlugs(businessId, wantedCategories)).map((c) => c.slug));
    for (const product of products) {
      if (product.categorySlug && !found.has(product.categorySlug)) {
        errors.push({ row: product.row, column: "category_slug", message: `No category "${product.categorySlug}"; create it first` });
      }
    }

    const owners = new Map(
      (await this.repos.variants.findBySkus(businessId, products.flatMap((p) => p.variants.map((v) => v.sku)))).map((v) => [
        v.sku,
        v.product.slug,
      ]),
    );
    for (const product of products) {
      for (const variant of product.variants) {
        const owner = owners.get(variant.sku);
        if (owner && owner !== product.slug) {
          errors.push({ row: variant.row, column: "sku", message: `${variant.sku} already belongs to product "${owner}"` });
        }
      }
    }
    return errors.slice(0, 100);
  }

  private async plan(businessId: string, products: ParsedProduct[], dryRun: boolean): Promise<ImportSummary> {
    const existingSkus = new Set(
      (await this.repos.variants.findBySkus(businessId, products.flatMap((p) => p.variants.map((v) => v.sku)))).map((v) => v.sku),
    );
    let productsCreated = 0;
    for (const product of products) if (!(await this.repos.products.findBySlug(businessId, product.slug))) productsCreated++;
    const variantCount = products.reduce((sum, p) => sum + p.variants.length, 0);
    return {
      dryRun,
      products: { created: productsCreated, updated: products.length - productsCreated },
      variants: { created: variantCount - existingSkus.size, updated: existingSkus.size },
    };
  }
}

function unique(values: (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))];
}

function invalid(errors: CsvRowError[]): BusinessRuleError {
  return new BusinessRuleError("The file has problems; nothing was imported", "IMPORT_INVALID", { errors });
}
