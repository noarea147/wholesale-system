import { randomUUID } from "node:crypto";
import type { bindRepositories } from "../../container.js";
import { generateToken, hashPassword } from "../../lib/crypto.js";
import { slugify } from "../../lib/slug.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { MediaRegistry } from "../media/storage/media-registry.js";
import {
  cloudinaryPublicId,
  coordinates,
  isBcryptHash,
  legacyPrice,
  locationCode,
  normalizeEmail,
  normalizePhone,
  productDescription,
  productSlug,
  productStatus,
  referralCode,
  splitAddress,
  variantSku,
} from "./legacy-mapping.js";
import type { LegacySource } from "./legacy-source.js";

type Repos = ReturnType<typeof bindRepositories>;

export interface MigrationOptions {
  /** The new business that receives the old catalogue, shops and customers. */
  businessSlug: string;
  dryRun: boolean;
  /** Cloudinary account of the old images (e.g. "gazprom-images"). */
  cloudinaryCloudName?: string;
  /** Country for migrated locations (ISO 3166-1 alpha-2). */
  country: string;
}

const counter = () => ({ created: 0, updated: 0, skipped: 0 });

export function emptyReport(dryRun: boolean) {
  return {
    dryRun,
    categories: counter(),
    products: counter(),
    variants: counter(),
    images: { linked: 0, missingAtProvider: 0, notOnCloudinary: 0 },
    locations: counter(),
    users: { created: 0, alreadyExisted: 0, skipped: 0, mustResetPassword: 0 },
    referralCodes: counter(),
    notMigrated: { orders: 0, admins: 0, checkoutPointPoints: [] as { code: string; points: number }[] },
    /** Old point-of-sale operators: invite them as staff (joining requires their consent). */
    invites: [] as { email: string; locationCode: string }[],
    warnings: [] as string[],
  };
}

export type MigrationReport = ReturnType<typeof emptyReport>;

class DryRunRollback extends Error {
  constructor(readonly report: MigrationReport) {
    super("dry run");
  }
}

/**
 * Copies the old Gazprom data into one business, in a single transaction.
 * Re-runnable: everything is matched by natural keys (category/product slug, SKU, location code,
 * email, referral code), existing accounts are never overwritten, and a dry run executes the
 * exact same transaction and then rolls it back — so its report is what a real run would do.
 */
export class LegacyMigrator {
  constructor(
    private readonly source: LegacySource,
    private readonly transaction: TransactionRunner<Repos>,
    private readonly media: MediaRegistry | null,
  ) {}

  async run(options: MigrationOptions): Promise<MigrationReport> {
    const legacy = {
      categories: await this.source.categories(),
      products: await this.source.products(),
      pointsOfSale: await this.source.pointsOfSale(),
      users: await this.source.users(),
      checkoutPoints: await this.source.checkoutPoints(),
      orders: await this.source.count("orders"),
      admins: await this.source.count("admins"),
    };

    try {
      return await this.transaction(async (repos) => {
        const report = emptyReport(options.dryRun);
        const business = await repos.businesses.findBySlug(options.businessSlug);
        if (!business) throw new Error(`No business with slug "${options.businessSlug}"`);

        const categoryIds = await this.categories(repos, business.id, legacy.categories, report);
        const userIds = await this.users(repos, business.id, legacy.users, report);
        const locationIds = await this.locations(repos, business.id, legacy.pointsOfSale, userIds, options, report);
        await this.products(repos, business.id, business.currency, legacy.products, categoryIds, options, report);
        await this.referrals(repos, business.id, legacy.checkoutPoints, userIds, locationIds, report);

        report.notMigrated.orders = legacy.orders;
        report.notMigrated.admins = legacy.admins;
        report.warnings = report.warnings.slice(0, 200);
        await repos.audit.record({
          businessId: business.id,
          actorUserId: null,
          action: "legacy.migrated",
          targetType: "business",
          targetId: business.id,
          data: JSON.parse(JSON.stringify({ ...report, warnings: report.warnings.length, invites: report.invites.length })),
        });

        if (options.dryRun) throw new DryRunRollback(report);
        return report;
      });
    } catch (error) {
      if (error instanceof DryRunRollback) return error.report;
      throw error;
    }
  }

  private async categories(repos: Repos, businessId: string, rows: Awaited<ReturnType<LegacySource["categories"]>>, report: MigrationReport) {
    const ids = new Map<string, string>();
    for (const row of rows) {
      const name = row.name?.trim();
      if (!name) {
        report.categories.skipped++;
        report.warnings.push(`Category ${row._id}: no name`);
        continue;
      }
      const slug = slugify(name, "category");
      const [existing] = await repos.categories.findBySlugs(businessId, [slug]);
      if (existing) {
        await repos.categories.update(businessId, existing.id, { name: name.slice(0, 80) });
        ids.set(String(row._id), existing.id);
        report.categories.updated++;
      } else {
        const created = await repos.categories.create(businessId, { name: name.slice(0, 80), slug, parentId: null, position: 0 });
        ids.set(String(row._id), created.id);
        report.categories.created++;
      }
    }
    return ids;
  }

  /** Customers keep their password (bcrypt, upgraded at next login). Existing accounts are never touched. */
  private async users(repos: Repos, businessId: string, rows: Awaited<ReturnType<LegacySource["users"]>>, report: MigrationReport) {
    const ids = new Map<string, { id: string; email: string; role: string }>();
    for (const row of rows) {
      const email = normalizeEmail(row.email);
      if (!email) {
        report.users.skipped++;
        report.warnings.push(`User ${row._id}: invalid email "${row.email ?? ""}"`);
        continue;
      }
      const role = row.role ?? "user";
      const existing = await repos.users.findByEmail(email);
      if (existing) {
        ids.set(String(row._id), { id: existing.id, email, role });
        report.users.alreadyExisted++;
        continue;
      }

      let passwordHash = row.password;
      if (!isBcryptHash(passwordHash)) {
        passwordHash = await hashPassword(generateToken()); // unusable: "forgot password" sets a new one
        report.users.mustResetPassword++;
      }
      const user = await repos.users.create({
        email,
        passwordHash,
        fullName: (row.fullName?.trim() || email.split("@")[0]!).slice(0, 120),
        phone: normalizePhone(row.phone),
        locale: "fr", // the old system was French-first; users can switch in their profile
      });
      if (row.isVerified) await repos.users.markEmailVerified(user.id, new Date());
      if (role === "admin") report.warnings.push(`${email} was an admin in the old app; migrated as a regular user`);
      if (role !== "business") await repos.customers.ensure(businessId, user.id);
      ids.set(String(row._id), { id: user.id, email, role });
      report.users.created++;
    }
    return ids;
  }

  private async locations(
    repos: Repos,
    businessId: string,
    rows: Awaited<ReturnType<LegacySource["pointsOfSale"]>>,
    users: Map<string, { email: string }>,
    options: MigrationOptions,
    report: MigrationReport,
  ) {
    const ids = new Map<string, string>();
    for (const row of rows) {
      const name = row.name?.trim();
      if (!name || name === "defaultPoinOfSale") {
        report.locations.skipped++; // the old app's internal fallback, not a real shop
        continue;
      }
      const position = coordinates(row.location);
      if (!position) {
        report.locations.skipped++;
        report.warnings.push(`Point of sale "${name}": no valid coordinates; create it by hand`);
        continue;
      }
      const code = locationCode(name);
      const address = splitAddress(row.address);
      const data = {
        type: "POINT_OF_SALE" as const,
        name: name.slice(0, 120),
        code,
        phone: normalizePhone(row.publicPhone),
        addressLine: address.line.slice(0, 200),
        city: address.city.slice(0, 100),
        country: options.country,
        ...position,
        sellsOnline: true,
        deliveryRadiusKm: null,
        openingHours: null,
        status: row.isVerified ? ("ACTIVE" as const) : ("INACTIVE" as const),
      };
      const existing = await repos.locations.findByCode(businessId, code);
      const location = existing ? await repos.locations.update(businessId, existing.id, data) : await repos.locations.create(businessId, data);
      if (existing) report.locations.updated++;
      else report.locations.created++;
      ids.set(String(row._id), location.id);

      const owner = row.user ? users.get(String(row.user)) : undefined;
      if (owner) report.invites.push({ email: owner.email, locationCode: code });
    }
    return ids;
  }

  private async products(
    repos: Repos,
    businessId: string,
    currency: string,
    rows: Awaited<ReturnType<LegacySource["products"]>>,
    categories: Map<string, string>,
    options: MigrationOptions,
    report: MigrationReport,
  ) {
    for (const row of rows) {
      const name = row.title?.trim();
      if (!name) {
        report.products.skipped++;
        report.warnings.push(`Product ${row._id}: no title`);
        continue;
      }
      const slug = productSlug(row);
      const data = {
        name: name.slice(0, 200),
        description: productDescription(row),
        categoryId: row.category ? (categories.get(String(row.category)) ?? null) : null,
      };
      const existing = await repos.products.findBySlug(businessId, slug);
      const product = existing ? await repos.products.update(businessId, existing.id, data) : await repos.products.create(businessId, { ...data, slug, vatRateBps: null, status: "DRAFT" });
      if (existing) report.products.updated++;
      else report.products.created++;

      for (const [position, volume] of (row.volumes ?? []).entries()) {
        const variantName = volume.volume?.trim();
        const price = legacyPrice(volume.price, currency);
        if (!variantName || price === null) {
          report.variants.skipped++;
          report.warnings.push(`Product "${slug}": volume ${position + 1} has no name or a bad price (${String(volume.price)})`);
          continue;
        }
        const sku = variantSku(slug, variantName);
        const [known] = await repos.variants.findBySkus(businessId, [sku]);
        if (known && known.productId !== product.id) {
          report.variants.skipped++;
          report.warnings.push(`SKU ${sku} already belongs to product "${known.product.slug}"`);
          continue;
        }
        const variantData = {
          sku,
          name: variantName.slice(0, 120),
          options: { volume: variantName.slice(0, 80) },
          price,
          compareAtPrice: null,
          minOrderQuantity: 1,
          status: "ACTIVE" as const,
          position,
        };
        if (known) {
          await repos.variants.update(businessId, known.id, variantData);
          report.variants.updated++;
        } else {
          await repos.variants.create(businessId, product.id, variantData);
          report.variants.created++;
        }
      }

      const status = productStatus(row.status, (await repos.variants.countActive(businessId, product.id)) > 0);
      await repos.products.update(businessId, product.id, { status });
      await this.image(repos, businessId, product.id, row.image, name, options, report);
    }
  }

  /** Old Cloudinary images become READY uploads after checking they still exist; local file names are reported. */
  private async image(
    repos: Repos,
    businessId: string,
    productId: string,
    url: string | undefined,
    alt: string,
    options: MigrationOptions,
    report: MigrationReport,
  ) {
    if (!url) return;
    const publicId = options.cloudinaryCloudName ? cloudinaryPublicId(url, options.cloudinaryCloudName) : null;
    if (!publicId) {
      report.images.notOnCloudinary++;
      report.warnings.push(`Image "${url}" is not on Cloudinary; upload it again from the dashboard`);
      return;
    }
    const current = await repos.products.findById(businessId, productId);
    if (current && current.images.length > 0) return; // never replace images set after the migration

    let upload = await repos.uploads.findByKey("CLOUDINARY", publicId);
    if (!upload) {
      const storage = this.media?.get("CLOUDINARY");
      if (!storage) {
        report.warnings.push("Cloudinary is not configured; images were not migrated");
        return;
      }
      const stored = await storage.inspect(publicId);
      if (!stored) {
        report.images.missingAtProvider++;
        report.warnings.push(`Image ${publicId} no longer exists at Cloudinary`);
        return;
      }
      const now = new Date();
      upload = await repos.uploads.create({
        id: randomUUID(),
        businessId,
        provider: "CLOUDINARY",
        key: publicId,
        purpose: "PRODUCT_IMAGE",
        contentType: stored.contentType || "image/jpeg",
        maxBytes: Math.max(stored.bytes, 10 * 1024 * 1024),
        status: "READY",
        bytes: stored.bytes,
        width: stored.width,
        height: stored.height,
        url: storage.publicUrl(publicId),
        expiresAt: now,
        readyAt: now,
      });
    }
    await repos.products.replaceImages(businessId, productId, [{ uploadId: upload.id, alt: alt.slice(0, 200) }]);
    report.images.linked++;
  }

  /** Checkout points become referral codes at 0% (the old "points" were not money; set a rate later). */
  private async referrals(
    repos: Repos,
    businessId: string,
    rows: Awaited<ReturnType<LegacySource["checkoutPoints"]>>,
    users: Map<string, { id: string }>,
    locations: Map<string, string>,
    report: MigrationReport,
  ) {
    for (const row of rows) {
      const code = referralCode(row.checkoutPointUniqueId);
      const partner = users.get(String(row.partner ?? row.owner ?? ""));
      if (!code || !partner) {
        report.referralCodes.skipped++;
        report.warnings.push(`Checkout point "${row.checkoutPointUniqueId ?? row._id}": ${code ? "partner not migrated" : "ID cannot be a code"}`);
        continue;
      }
      if (row.points) report.notMigrated.checkoutPointPoints.push({ code, points: row.points });
      if (await repos.referrals.codeExists(businessId, code)) {
        report.referralCodes.updated++;
        continue;
      }
      await repos.referrals.create({
        businessId,
        code,
        partnerUserId: partner.id,
        commissionBps: 0,
        locationId: row.linkedPointOfSale ? (locations.get(String(row.linkedPointOfSale)) ?? null) : null,
      });
      report.referralCodes.created++;
    }
  }
}
