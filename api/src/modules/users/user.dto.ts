import type { User } from "@prisma/client";
import { isLocale, type Locale } from "../../lib/locale.js";

/** The only shape of a user that ever leaves the API. */
export interface UserDto {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  platformRole: User["platformRole"];
  emailVerified: boolean;
  /** Language of the emails and notifications this user receives. */
  locale: Locale;
  createdAt: string;
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    platformRole: user.platformRole,
    emailVerified: user.emailVerifiedAt !== null,
    locale: isLocale(user.locale) ? user.locale : "fr", // the database CHECK allows only these
    createdAt: user.createdAt.toISOString(),
  };
}
