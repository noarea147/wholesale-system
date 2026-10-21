import type { Prisma, Product, ProductImage, ProductStatus, Upload, Variant } from "@prisma/client";
import type { Db } from "../../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../../lib/pagination.js";
import type { Tx } from "../../../lib/transaction.js";

export type ProductWithDetails = Product & {
  variants: Variant[];
  images: (ProductImage & { upload: Pick<Upload, "provider" | "url" | "width" | "height"> })[];
};

export interface ProductFilters {
  status?: ProductStatus;
  categoryId?: string;
  q?: string;
}

export interface ProductData {
  name: string;
  slug: string;
  description: string;
  categoryId: string | null;
  vatRateBps: number | null;
  status: ProductStatus;
}

export interface ImageData {
  uploadId: string;
  alt: string;
}

const details = {
  variants: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  images: {
    orderBy: { position: "asc" },
    include: { upload: { select: { provider: true, url: true, width: true, height: true } } },
  },
} satisfies Prisma.ProductInclude;

export class ProductRepository {
  constructor(private readonly db: Db | Tx) {}

  async list(businessId: string, filters: ProductFilters, page: PageQuery): Promise<Page<ProductWithDetails>> {
    const rows = await this.db.product.findMany({
      where: {
        businessId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(filters.q
          ? {
              OR: [
                { name: { contains: filters.q, mode: "insensitive" } },
                { variants: { some: { sku: { contains: filters.q, mode: "insensitive" } } } },
              ],
            }
          : {}),
      },
      include: details,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  findById(businessId: string, id: string): Promise<ProductWithDetails | null> {
    return this.db.product.findUnique({ where: { businessId_id: { businessId, id } }, include: details });
  }

  findBySlug(businessId: string, slug: string): Promise<Product | null> {
    return this.db.product.findUnique({ where: { businessId_slug: { businessId, slug } } });
  }

  /** Every product with its variants and category slug, for the catalog export. */
  exportAll(businessId: string) {
    return this.db.product.findMany({
      where: { businessId },
      include: {
        category: { select: { slug: true } },
        variants: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
      },
      orderBy: [{ slug: "asc" }],
    });
  }

  async slugExists(businessId: string, slug: string, exceptId?: string): Promise<boolean> {
    const count = await this.db.product.count({ where: { businessId, slug, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
    return count > 0;
  }

  create(businessId: string, data: ProductData): Promise<Product> {
    return this.db.product.create({ data: { businessId, ...data } });
  }

  update(businessId: string, id: string, data: Partial<ProductData>): Promise<Product> {
    return this.db.product.update({ where: { businessId_id: { businessId, id } }, data });
  }

  async delete(businessId: string, id: string): Promise<void> {
    await this.db.product.delete({ where: { businessId_id: { businessId, id } } });
  }

  /**
   * Locks the product row until the transaction ends and returns its status.
   * Serialises changes that must respect "an ACTIVE product has an active variant".
   */
  async lock(businessId: string, id: string): Promise<ProductStatus | null> {
    const rows = await this.db.$queryRaw<{ status: ProductStatus }[]>`
      SELECT status FROM products WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return rows[0]?.status ?? null;
  }

  async replaceImages(businessId: string, productId: string, images: ImageData[]): Promise<void> {
    await this.db.productImage.deleteMany({ where: { businessId, productId } });
    await this.db.productImage.createMany({
      data: images.map((image, position) => ({ businessId, productId, ...image, position })),
    });
  }
}
