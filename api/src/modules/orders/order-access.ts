import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Guest order links. The token is an HMAC of the order ID, so it never needs to be stored
 * in clear text, and a retried checkout (same Idempotency-Key) can hand the same link back.
 * Rotating the secret invalidates every outstanding guest link.
 */
export class OrderAccessTokens {
  private readonly key: Buffer;

  constructor(secret: string) {
    // Domain-separated from other uses of the same secret.
    this.key = createHmac("sha256", secret).update("order-access-token:v1").digest();
  }

  issue(orderId: string): string {
    return createHmac("sha256", this.key).update(orderId).digest("base64url");
  }

  verify(orderId: string, token: string): boolean {
    const expected = Buffer.from(this.issue(orderId));
    const given = Buffer.from(token);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
}
