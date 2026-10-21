import type { MemberRole, PlatformRole } from "@prisma/client";
import type { Locale } from "../lib/locale.js";

export interface AuthContext {
  userId: string;
  sessionId: string;
  platformRole: PlatformRole;
  emailVerified: boolean;
}

export interface MembershipContext {
  businessId: string;
  userId: string;
  role: MemberRole;
  currency: string;
  /**
   * A platform admin acting in a business they are not a member of (support access): owner rights,
   * every change audited under the admin's own name.
   */
  support?: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
      /** The caller's language (Accept-Language, else DEFAULT_LOCALE): emails and notifications they cause use it. */
      locale: Locale;
      auth?: AuthContext;
      membership?: MembershipContext;
    }
  }
}
