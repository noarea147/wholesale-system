/**
 * Shapes of the old Gazprom MongoDB documents (from gazprom-be/*.model.js), only the fields
 * the migration reads. Everything is optional: old data was never validated.
 */
export interface LegacyId {
  toString(): string;
}

export interface LegacyCategory {
  _id: LegacyId;
  name?: string;
  description?: string;
}

export interface LegacyProduct {
  _id: LegacyId;
  title?: string;
  slug?: string;
  subtitle?: string;
  description?: string;
  specification?: string;
  volumes?: { volume?: string; price?: number | string; status?: string }[];
  image?: string;
  status?: string; // DRAFT | DELETED | PUBLISHED
  category?: LegacyId | null;
}

export interface LegacyPointOfSale {
  _id: LegacyId;
  name?: string;
  address?: string;
  publicPhone?: string;
  user?: LegacyId | null;
  location?: { coordinates?: number[] } | null; // GeoJSON [lng, lat]
  isVerified?: boolean;
}

export interface LegacyUser {
  _id: LegacyId;
  fullName?: string;
  email?: string;
  password?: string; // bcrypt
  phone?: string;
  role?: string; // user | business | admin
  isVerified?: boolean;
}

export interface LegacyCheckoutPoint {
  _id: LegacyId;
  owner?: LegacyId | null;
  partner?: LegacyId | null;
  checkoutPointUniqueId?: string;
  linkedPointOfSale?: LegacyId | null;
  points?: number;
}

/** Where the old data comes from (MongoDB in production, fixtures in tests). Read-only. */
export interface LegacySource {
  categories(): Promise<LegacyCategory[]>;
  products(): Promise<LegacyProduct[]>;
  pointsOfSale(): Promise<LegacyPointOfSale[]>;
  users(): Promise<LegacyUser[]>;
  checkoutPoints(): Promise<LegacyCheckoutPoint[]>;
  /** Documents that are deliberately not migrated, reported for the record. */
  count(collection: "orders" | "admins"): Promise<number>;
}
