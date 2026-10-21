-- Reorder levels and low-stock alerts.
ALTER TABLE "variants" ADD COLUMN "reorder_level" INTEGER;
ALTER TABLE "variants" ADD CONSTRAINT "variants_reorder_level_non_negative" CHECK ("reorder_level" IS NULL OR "reorder_level" >= 0);

CREATE TABLE "low_stock_alerts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    CONSTRAINT "low_stock_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "low_stock_alerts_business_id_resolved_at_idx" ON "low_stock_alerts"("business_id", "resolved_at");
-- At most one open alert per item and location: concurrent workers cannot alert twice.
CREATE UNIQUE INDEX "low_stock_alerts_one_open" ON "low_stock_alerts"("location_id", "variant_id") WHERE "resolved_at" IS NULL;
