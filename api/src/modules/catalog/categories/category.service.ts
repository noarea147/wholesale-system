import { BusinessRuleError, ConflictError, NotFoundError } from "../../../lib/errors.js";
import { slugify, uniqueSlug } from "../../../lib/slug.js";
import type { CategoryRepository } from "./category.repository.js";
import { toCategoryDto, type CategoryDto } from "./category.dto.js";
import type { CreateCategoryInput, UpdateCategoryInput } from "./category.schemas.js";

/**
 * Categories form a two-level tree (root → child). That covers shop navigation
 * without recursive queries or cycle detection.
 */
export class CategoryService {
  constructor(private readonly categories: CategoryRepository) {}

  async list(businessId: string): Promise<CategoryDto[]> {
    return (await this.categories.list(businessId)).map(toCategoryDto);
  }

  async create(businessId: string, input: CreateCategoryInput): Promise<CategoryDto> {
    const parentId = input.parentId ?? null;
    if (parentId) await this.assertValidParent(businessId, parentId, null);

    const slug = input.slug
      ? await this.assertSlugFree(businessId, input.slug)
      : await uniqueSlug(slugify(input.name, "category"), (candidate) => this.categories.slugExists(businessId, candidate));

    const category = await this.categories.create(businessId, {
      name: input.name,
      slug,
      parentId,
      position: input.position ?? 0,
    });
    return toCategoryDto(category);
  }

  async update(businessId: string, categoryId: string, input: UpdateCategoryInput): Promise<CategoryDto> {
    const current = await this.categories.findById(businessId, categoryId);
    if (!current) throw new NotFoundError("Category");

    if (input.parentId) await this.assertValidParent(businessId, input.parentId, categoryId);
    if (input.slug && input.slug !== current.slug) await this.assertSlugFree(businessId, input.slug, categoryId);

    return toCategoryDto(await this.categories.update(businessId, categoryId, input));
  }

  async delete(businessId: string, categoryId: string): Promise<void> {
    if (!(await this.categories.findById(businessId, categoryId))) throw new NotFoundError("Category");

    const usage = await this.categories.usage(businessId, categoryId);
    if (usage.children > 0 || usage.products > 0) {
      throw new ConflictError(
        `Category still has ${usage.children} subcategories and ${usage.products} products; move them first`,
        "CATEGORY_NOT_EMPTY",
      );
    }
    await this.categories.delete(businessId, categoryId);
  }

  /** A parent must be a root category of the same business, and a category with children cannot become a child. */
  private async assertValidParent(businessId: string, parentId: string, categoryId: string | null): Promise<void> {
    if (parentId === categoryId) throw new BusinessRuleError("A category cannot be its own parent", "INVALID_PARENT");

    const parent = await this.categories.findById(businessId, parentId);
    if (!parent) throw new NotFoundError("Parent category");
    if (parent.parentId) throw new BusinessRuleError("Categories can only be nested one level deep", "INVALID_PARENT");

    if (categoryId && (await this.categories.usage(businessId, categoryId)).children > 0) {
      throw new BusinessRuleError("A category with subcategories cannot be nested", "INVALID_PARENT");
    }
  }

  private async assertSlugFree(businessId: string, slug: string, exceptId?: string): Promise<string> {
    if (await this.categories.slugExists(businessId, slug, exceptId)) {
      throw new ConflictError("Slug is already used by another category", "SLUG_TAKEN");
    }
    return slug;
  }
}
