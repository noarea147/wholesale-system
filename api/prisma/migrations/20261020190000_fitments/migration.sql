-- Vehicle finder: which items fit which vehicles.
CREATE TABLE "fitments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "engine" TEXT NOT NULL DEFAULT '',
    "year_from" INTEGER,
    "year_to" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "fitments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fitments_names" CHECK (length("make") BETWEEN 1 AND 80 AND length("model") BETWEEN 1 AND 80 AND length("engine") <= 80 AND length("note") <= 200),
    CONSTRAINT "fitments_years" CHECK (
        ("year_from" IS NULL OR "year_from" BETWEEN 1900 AND 2100)
        AND ("year_to" IS NULL OR "year_to" BETWEEN 1900 AND 2100)
        AND ("year_from" IS NULL OR "year_to" IS NULL OR "year_from" <= "year_to"))
);
CREATE INDEX "fitments_business_id_make_model_idx" ON "fitments"("business_id", "make", "model");
CREATE INDEX "fitments_business_id_variant_id_idx" ON "fitments"("business_id", "variant_id");
ALTER TABLE "fitments" ADD CONSTRAINT "fitments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fitments" ADD CONSTRAINT "fitments_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variants"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
