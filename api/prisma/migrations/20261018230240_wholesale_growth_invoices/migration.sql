-- CreateEnum
CREATE TYPE "TradeApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ReferralCodeStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "CommissionEntryType" AS ENUM ('EARNED', 'PAYOUT');

-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('PERCENT', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "PromotionStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'TRADE_APPLICATION_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE 'TRADE_APPLICATION_DECIDED';

-- AlterTable
ALTER TABLE "business_customers" ADD COLUMN     "company_name" TEXT,
ADD COLUMN     "tax_id" TEXT;

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "legal_address" TEXT,
ADD COLUMN     "legal_name" TEXT,
ADD COLUMN     "tax_id" TEXT,
ADD COLUMN     "vat_rate_bps" INTEGER NOT NULL DEFAULT 1900;

-- AlterTable
ALTER TABLE "order_lines" ADD COLUMN     "vat_rate_bps" INTEGER NOT NULL DEFAULT 1900;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "commission_bps" INTEGER,
ADD COLUMN     "delivery_vat_rate_bps" INTEGER NOT NULL DEFAULT 1900,
ADD COLUMN     "discount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "promotion_id" UUID,
ADD COLUMN     "referral_code_id" UUID;

-- AlterTable
ALTER TABLE "price_lists" ADD COLUMN     "min_order_amount" INTEGER;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "vat_rate_bps" INTEGER;

-- AlterTable
ALTER TABLE "variants" ADD COLUMN     "min_order_quantity" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "trade_applications" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "tax_id" TEXT,
    "phone" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "status" "TradeApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "price_list_id" UUID,
    "decided_by_id" UUID,
    "decision_note" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trade_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_codes" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "partner_user_id" UUID NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "location_id" UUID,
    "status" "ReferralCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "referral_code_id" UUID NOT NULL,
    "partner_user_id" UUID NOT NULL,
    "type" "CommissionEntryType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "order_id" UUID,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "min_subtotal" INTEGER,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "max_redemptions" INTEGER,
    "redemptions" INTEGER NOT NULL DEFAULT 0,
    "once_per_customer" BOOLEAN NOT NULL DEFAULT false,
    "status" "PromotionStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "seller" JSONB NOT NULL,
    "buyer" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "totals" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trade_applications_business_id_status_created_at_idx" ON "trade_applications"("business_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "trade_applications_user_id_created_at_idx" ON "trade_applications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "referral_codes_partner_user_id_idx" ON "referral_codes"("partner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_business_id_id_key" ON "referral_codes"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_business_id_code_key" ON "referral_codes"("business_id", "code");

-- CreateIndex
CREATE INDEX "commission_entries_partner_user_id_created_at_idx" ON "commission_entries"("partner_user_id", "created_at");

-- CreateIndex
CREATE INDEX "commission_entries_business_id_referral_code_id_created_at_idx" ON "commission_entries"("business_id", "referral_code_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_business_id_code_key" ON "promotions"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_order_id_key" ON "invoices"("order_id");

-- CreateIndex
CREATE INDEX "invoices_business_id_issued_at_idx" ON "invoices"("business_id", "issued_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_business_id_number_key" ON "invoices"("business_id", "number");

-- AddForeignKey
ALTER TABLE "trade_applications" ADD CONSTRAINT "trade_applications_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trade_applications" ADD CONSTRAINT "trade_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_partner_user_id_fkey" FOREIGN KEY ("partner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_business_id_referral_code_id_fkey" FOREIGN KEY ("business_id", "referral_code_id") REFERENCES "referral_codes"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Rates and minimums ──
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_vat_rate_range" CHECK ("vat_rate_bps" BETWEEN 0 AND 10000);
ALTER TABLE "products" ADD CONSTRAINT "products_vat_rate_range" CHECK ("vat_rate_bps" IS NULL OR "vat_rate_bps" BETWEEN 0 AND 10000);
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_vat_rate_range" CHECK ("vat_rate_bps" BETWEEN 0 AND 10000);
ALTER TABLE "variants" ADD CONSTRAINT "variants_min_order_quantity_positive" CHECK ("min_order_quantity" >= 1);
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_min_order_non_negative" CHECK ("min_order_amount" IS NULL OR "min_order_amount" >= 0);

-- ── Orders: the discount is part of the arithmetic ──
ALTER TABLE "orders" DROP CONSTRAINT "orders_total_adds_up";
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_adds_up"
  CHECK ("total"::bigint = "subtotal"::bigint - "discount"::bigint + "delivery_fee"::bigint);
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_within_subtotal" CHECK ("discount" >= 0 AND "discount" <= "subtotal");
ALTER TABLE "orders" ADD CONSTRAINT "orders_commission_range" CHECK ("commission_bps" IS NULL OR "commission_bps" BETWEEN 0 AND 5000);
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_vat_range" CHECK ("delivery_vat_rate_bps" BETWEEN 0 AND 10000);

CREATE OR REPLACE FUNCTION "orders_money_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.discount IS DISTINCT FROM OLD.discount
     OR NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee
     OR NEW.total IS DISTINCT FROM OLD.total
     OR NEW.pricing_mode IS DISTINCT FROM OLD.pricing_mode
     OR NEW.fulfilment_type IS DISTINCT FROM OLD.fulfilment_type
     OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
     OR NEW.promotion_id IS DISTINCT FROM OLD.promotion_id
     OR NEW.referral_code_id IS DISTINCT FROM OLD.referral_code_id
     OR NEW.commission_bps IS DISTINCT FROM OLD.commission_bps
     OR NEW.delivery_vat_rate_bps IS DISTINCT FROM OLD.delivery_vat_rate_bps THEN
    RAISE EXCEPTION 'order amounts and terms are immutable after checkout';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── Promotions ──
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_value_valid" CHECK ("value" > 0 AND ("kind" <> 'PERCENT' OR "value" <= 10000));
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_redemptions_within_cap"
  CHECK ("redemptions" >= 0 AND ("max_redemptions" IS NULL OR "redemptions" <= "max_redemptions"));
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_window_valid" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_min_subtotal_non_negative" CHECK ("min_subtotal" IS NULL OR "min_subtotal" >= 0);

-- ── Referrals & commission ledger ──
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_commission_range" CHECK ("commission_bps" BETWEEN 0 AND 5000);
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_sign"
  CHECK (("type" = 'EARNED' AND "amount" >= 0 AND "order_id" IS NOT NULL) OR ("type" = 'PAYOUT' AND "amount" < 0));
CREATE UNIQUE INDEX "commission_entries_one_per_order" ON "commission_entries" ("order_id") WHERE "type" = 'EARNED';
CREATE TRIGGER "commission_entries_append_only" BEFORE UPDATE OR DELETE ON "commission_entries"
  FOR EACH ROW EXECUTE FUNCTION "forbid_row_changes"();

-- ── Trade applications: one pending per customer and shop ──
CREATE UNIQUE INDEX "trade_applications_one_pending" ON "trade_applications" ("business_id", "user_id") WHERE "status" = 'PENDING';

-- ── Invoices are final ──
CREATE TRIGGER "invoices_append_only" BEFORE UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION "forbid_row_changes"();
