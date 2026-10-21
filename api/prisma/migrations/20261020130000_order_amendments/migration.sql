-- Businesses may change the quantities of an open order (an item refused at the door, a customer
-- asking for one more). Amounts still never change silently: only inside a transaction that set
-- app.order_amendment = 'on' (OrderAmendmentService), only while the order is open, and every
-- change leaves an append-only order_amendments record.

ALTER TYPE "NotificationType" ADD VALUE 'ORDER_AMENDED';

CREATE TABLE "order_amendments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "reason" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_amendments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_amendments_reason_present" CHECK (length(trim("reason")) >= 3)
);
CREATE INDEX "order_amendments_order_id_idx" ON "order_amendments"("order_id");
ALTER TABLE "order_amendments" ADD CONSTRAINT "order_amendments_business_id_order_id_fkey"
  FOREIGN KEY ("business_id", "order_id") REFERENCES "orders"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "order_amendments_append_only" BEFORE UPDATE OR DELETE ON "order_amendments"
  FOR EACH ROW EXECUTE FUNCTION "forbid_row_changes"();

CREATE OR REPLACE FUNCTION "amendment_in_progress"() RETURNS boolean AS $$
  SELECT coalesce(current_setting('app.order_amendment', true), '') = 'on';
$$ LANGUAGE sql STABLE;

-- Terms never change; amounts only through an amendment of an open order.
CREATE OR REPLACE FUNCTION "orders_money_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee
     OR NEW.pricing_mode IS DISTINCT FROM OLD.pricing_mode
     OR NEW.fulfilment_type IS DISTINCT FROM OLD.fulfilment_type
     OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
     OR NEW.promotion_id IS DISTINCT FROM OLD.promotion_id
     OR NEW.referral_code_id IS DISTINCT FROM OLD.referral_code_id
     OR NEW.commission_bps IS DISTINCT FROM OLD.commission_bps
     OR NEW.delivery_vat_rate_bps IS DISTINCT FROM OLD.delivery_vat_rate_bps THEN
    RAISE EXCEPTION 'order terms are immutable after checkout';
  END IF;
  IF (NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.discount IS DISTINCT FROM OLD.discount OR NEW.total IS DISTINCT FROM OLD.total)
     AND NOT ("amendment_in_progress"() AND OLD.status NOT IN ('COMPLETED', 'CANCELLED')) THEN
    RAISE EXCEPTION 'order amounts change only through an amendment of an open order';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Lines: appended at checkout; afterwards only an amendment of an open order may change a
-- quantity (and its line total) or remove a line. Prices and descriptions never change.
CREATE OR REPLACE FUNCTION "order_lines_guard"() RETURNS trigger AS $$
DECLARE
  order_status "OrderStatus";
BEGIN
  SELECT status INTO order_status FROM orders WHERE id = OLD.order_id;
  IF NOT "amendment_in_progress"() OR order_status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'order lines change only through an amendment of an open order';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.business_id, NEW.order_id, NEW.variant_id, NEW.product_name, NEW.variant_name, NEW.sku,
                           NEW.unit_price, NEW.retail_unit_price, NEW.vat_rate_bps)
                     IS DISTINCT FROM (OLD.id, OLD.business_id, OLD.order_id, OLD.variant_id, OLD.product_name, OLD.variant_name, OLD.sku,
                           OLD.unit_price, OLD.retail_unit_price, OLD.vat_rate_bps) THEN
    RAISE EXCEPTION 'an amendment changes quantities only';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER "order_lines_append_only" ON "order_lines";
CREATE TRIGGER "order_lines_guard" BEFORE UPDATE OR DELETE ON "order_lines"
  FOR EACH ROW EXECUTE FUNCTION "order_lines_guard"();
