import type { Category } from "@prisma/client";
import type { Db } from "../../../lib/db.js";
import type { Tx } from "../../../lib/transaction.js";

export interface CategoryData {
  name: string;
  slug: string;
  parentId: string | null;
  position: number;
}

export class CategoryRepository {
  constructor(private readonly db: Db | Tx) {}

  list(businessId: string): Promise<Category[]> {
    return this.db.category.findMany({ where: { businessId }, orderBy: [{ position: "asc" }, { name: "asc" }] });
  }

  findById(businessId: string, id: string): Promise<Category | null> {
    return this.db.category.findUnique({ where: { businessId_id: { businessId, id } } });
  }

  findBySlugs(businessId: string, slugs: string[]): Promise<Category[]> {
    return this.db.category.findMany({ where: { businessId, slug: { in: slugs } } });
  }

  async slugExists(businessId: string, slug: string, exceptId?: string): Promise<boolean> {
    const count = await this.db.category.count({ where: { businessId, slug, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
    return count > 0;
  }

  create(businessId: string, data: CategoryData): Promise<Category> {
    return this.db.category.create({ data: { businessId, ...data } });
  }

  update(businessId: string, id: string, data: Partial<CategoryData>): Promise<Category> {
    return this.db.category.update({ where: { businessId_id: { businessId, id } }, data });
  }

  async delete(businessId: string, id: string): Promise<void> {
    await this.db.category.delete({ where: { businessId_id: { businessId, id } } });
  }

  async usage(businessId: string, id: string): Promise<{ children: number; products: number }> {
    const [children, products] = await Promise.all([
      this.db.category.count({ where: { businessId, parentId: id } }),
      this.db.product.count({ where: { businessId, categoryId: id } }),
    ]);
    return { children, products };
  }
}
