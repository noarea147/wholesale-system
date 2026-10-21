import { SignJWT, jwtVerify } from "jose";
import { UnauthorizedError } from "../../lib/errors.js";

const ISSUER = "platform-api";
const AUDIENCE = "platform";

export interface AccessTokenClaims {
  userId: string;
  sessionId: string;
}

/**
 * Access tokens are deliberately thin (user + session). Roles and status are read
 * from the database on every request, so they can never be stale or forged.
 */
export class AccessTokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    readonly ttlSeconds: number,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  sign(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSeconds}s`)
      .sign(this.key);
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ["HS256"],
      });
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string") throw new Error("Malformed claims");
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      throw new UnauthorizedError("Access token is invalid or expired", "TOKEN_INVALID");
    }
  }
}
