-- Returns after a completed order: a credit note offsets part of the (immutable) invoice.
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "restock_location_id" UUID,
    "lines" JSONB NOT NULL,
    "totals" JSONB NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "credit_notes_reason_present" CHECK (length(trim("reason")) >= 3),
    CONSTRAINT "credit_notes_total_positive" CHECK ((("totals"->>'totalInclVat')::bigint) > 0)
);
CREATE UNIQUE INDEX "credit_notes_business_id_number_key" ON "credit_notes"("business_id", "number");
CREATE INDEX "credit_notes_business_id_issued_at_idx" ON "credit_notes"("business_id", "issued_at");
CREATE INDEX "credit_notes_order_id_idx" ON "credit_notes"("order_id");
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Same business as the invoice, order and restock location (composite keys: no cross-business links).
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_order_fkey" FOREIGN KEY ("business_id", "order_id") REFERENCES "orders"("business_id", "id") ON DELETE RESTRICT;
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_location_fkey" FOREIGN KEY ("business_id", "restock_location_id") REFERENCES "locations"("business_id", "id") ON DELETE RESTRICT;
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT;
CREATE TRIGGER "credit_notes_append_only" BEFORE UPDATE OR DELETE ON "credit_notes"
  FOR EACH ROW EXECUTE FUNCTION "forbid_row_changes"();

-- Commission: a return takes back its share (negative, linked to the order).
ALTER TABLE "commission_entries" DROP CONSTRAINT "commission_entries_sign";
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_sign" CHECK (
  ("type" = 'EARNED' AND "amount" >= 0 AND "order_id" IS NOT NULL)
  OR ("type" = 'PAYOUT' AND "amount" < 0)
  OR ("type" = 'REVERSAL' AND "amount" < 0 AND "order_id" IS NOT NULL)
);
