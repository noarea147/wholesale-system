import { z } from "zod";
import { DOCUMENT_LOCALES } from "../../lib/locale.js";
import { amountSchema } from "../../lib/money.js";
import { timezoneSchema } from "../dispatch/opening-hours.js";

const SUPPORTED_CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

const businessNameSchema = z.string().trim().min(2).max(100);

export const createBusinessSchema = z.strictObject({
  name: businessNameSchema,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => SUPPORTED_CURRENCIES.has(code), { message: "Unsupported ISO 4217 currency code" }),
  timezone: timezoneSchema.optional(),
});

export const updateBusinessSchema = z
  .strictObject({
    name: businessNameSchema.optional(),
    deliveryEnabled: z.boolean().optional(),
    pickupEnabled: z.boolean().optional(),
    deliveryFee: amountSchema.optional(),
    freeDeliveryThreshold: amountSchema.nullable().optional(),
    timezone: timezoneSchema.optional(),
    /** How many opening-hours minutes a location has to confirm a new order. */
    orderConfirmationMinutes: z.number().int().min(1).max(240).optional(),
    legalName: z.string().trim().min(2).max(200).nullable().optional(),
    taxId: z.string().trim().min(3).max(50).nullable().optional(),
    legalAddress: z.string().trim().min(3).max(300).nullable().optional(),
    /** Default VAT in basis points (1900 = 19%). */
    vatRateBps: z.number().int().min(0).max(10_000).optional(),
    /** Language of invoices and credit notes. */
    locale: z.enum(DOCUMENT_LOCALES).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export type UpdateBusinessInput = z.infer<typeof updateBusinessSchema>;

const roleSchema = z.enum(["OWNER", "MANAGER", "STAFF"]);

export const changeMemberRoleSchema = z.strictObject({ role: roleSchema });

export const memberParamsSchema = z.object({ businessId: z.uuid(), userId: z.uuid() });

export type CreateBusinessInput = z.infer<typeof createBusinessSchema>;
