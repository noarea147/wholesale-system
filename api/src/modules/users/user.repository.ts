import type { Locale } from "../../lib/locale.js";
import type { User } from "@prisma/client";
import type { Tx } from "../../lib/transaction.js";
import type { Db } from "../../lib/db.js";

export interface CreateUserData {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string | null;
  locale: Locale;
}

export interface UpdateProfileData {
  locale?: Locale;
  fullName?: string;
  phone?: string | null;
}

export class UserRepository {
  constructor(private readonly db: Db | Tx) {}

  findById(id: string): Promise<User | null> {
    return this.db.user.findUnique({ where: { id } });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.db.user.findUnique({ where: { email } });
  }

  create(data: CreateUserData): Promise<User> {
    return this.db.user.create({ data });
  }

  updateProfile(id: string, data: UpdateProfileData): Promise<User> {
    return this.db.user.update({ where: { id }, data });
  }

  updatePasswordHash(id: string, passwordHash: string): Promise<User> {
    return this.db.user.update({ where: { id }, data: { passwordHash } });
  }

  /** A confirmed email change: the new address is verified by the act of confirming it. */
  changeEmail(id: string, email: string, verifiedAt: Date): Promise<User> {
    return this.db.user.update({ where: { id }, data: { email, emailVerifiedAt: verifiedAt } });
  }

  markEmailVerified(id: string, at: Date): Promise<User> {
    return this.db.user.update({ where: { id }, data: { emailVerifiedAt: at } });
  }
}
