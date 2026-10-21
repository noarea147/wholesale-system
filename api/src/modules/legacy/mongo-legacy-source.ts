import { MongoClient, type Db } from "mongodb";
import type {
  LegacyCategory,
  LegacyCheckoutPoint,
  LegacyPointOfSale,
  LegacyProduct,
  LegacySource,
  LegacyUser,
} from "./legacy-source.js";

/**
 * Reads the old database. Collection names are Mongoose's pluralised model names.
 * Only `find` and `countDocuments` are ever called: the old database is never modified.
 */
export class MongoLegacySource implements LegacySource {
  private constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
  ) {}

  static async connect(url: string, database: string): Promise<MongoLegacySource> {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 10_000, readPreference: "secondaryPreferred" });
    await client.connect();
    return new MongoLegacySource(client, client.db(database));
  }

  close(): Promise<void> {
    return this.client.close();
  }

  categories() {
    return this.all<LegacyCategory>("categories");
  }

  products() {
    return this.all<LegacyProduct>("products");
  }

  pointsOfSale() {
    return this.all<LegacyPointOfSale>("pointofsales");
  }

  users() {
    return this.all<LegacyUser>("users");
  }

  checkoutPoints() {
    return this.all<LegacyCheckoutPoint>("checkoutpoints");
  }

  count(collection: "orders" | "admins") {
    return this.db.collection(collection).countDocuments();
  }

  private all<T>(collection: string): Promise<T[]> {
    return this.db.collection(collection).find({}).toArray() as unknown as Promise<T[]>;
  }
}
