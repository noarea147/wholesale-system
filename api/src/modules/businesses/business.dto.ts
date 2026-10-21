import type { Business, MemberRole } from "@prisma/client";
import { asDocumentLocale, type DocumentLocale } from "../../lib/locale.js";
import { money, type Money } from "../../lib/money.js";
import type { MembershipWithUser } from "./membership.repository.js";

export interface BusinessDto {
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: Business["status"];
  createdAt: string;
  dispatch: { timezone: string; orderConfirmationMinutes: number };
  /** `locale`: the language invoices and credit notes are printed in. */
  invoicing: { legalName: string | null; taxId: string | null; legalAddress: string | null; vatRateBps: number; locale: DocumentLocale };
  checkout: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: Money;
    freeDeliveryThreshold: Money | null;
  };
  myRole?: MemberRole;
  /** The viewer is a platform admin acting here without being a member. */
  supportAccess?: boolean;
}

export interface MemberDto {
  userId: string;
  email: string;
  fullName: string;
  role: MemberRole;
  joinedAt: string;
}

export function toBusinessDto(business: Business, myRole?: MemberRole, supportAccess = false): BusinessDto {
  return {
    id: business.id,
    name: business.name,
    slug: business.slug,
    currency: business.currency,
    status: business.status,
    createdAt: business.createdAt.toISOString(),
    dispatch: { timezone: business.timezone, orderConfirmationMinutes: business.orderConfirmationMinutes },
    invoicing: {
      legalName: business.legalName,
      taxId: business.taxId,
      legalAddress: business.legalAddress,
      vatRateBps: business.vatRateBps,
      locale: asDocumentLocale(business.locale),
    },
    checkout: toCheckoutSettings(business),
    ...(myRole ? { myRole } : {}),
    ...(supportAccess ? { supportAccess: true } : {}),
  };
}

export function toMemberDto(membership: MembershipWithUser): MemberDto {
  return {
    userId: membership.user.id,
    email: membership.user.email,
    fullName: membership.user.fullName,
    role: membership.role,
    joinedAt: membership.createdAt.toISOString(),
  };
}

export function toCheckoutSettings(
  business: Pick<Business, "currency" | "deliveryEnabled" | "pickupEnabled" | "deliveryFee" | "freeDeliveryThreshold">,
): BusinessDto["checkout"] {
  return {
    deliveryEnabled: business.deliveryEnabled,
    pickupEnabled: business.pickupEnabled,
    deliveryFee: money(business.deliveryFee, business.currency),
    freeDeliveryThreshold:
      business.freeDeliveryThreshold === null ? null : money(business.freeDeliveryThreshold, business.currency),
  };
}
