import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import bcrypt from "bcryptjs";

/** URL-safe random secret, 256 bits by default. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/**
 * Tokens we hand out (refresh, email, reset) are high-entropy random values,
 * so a fast SHA-256 is the right hash for storing them. Passwords are not.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

/** Hashes migrated from the old system are bcrypt ($2a$/$2b$/$2y$); new ones are argon2id. */
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$/;

export function verifyPassword(hash: string, password: string): Promise<boolean> {
  if (BCRYPT_HASH.test(hash)) return bcrypt.compare(password, hash);
  return argon2.verify(hash, password);
}

/** True for legacy hashes that should be replaced (with argon2id) after the next successful login. */
export function needsRehash(hash: string): boolean {
  return BCRYPT_HASH.test(hash);
}
