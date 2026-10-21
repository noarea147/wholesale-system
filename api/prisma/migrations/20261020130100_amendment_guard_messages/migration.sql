-- Clearer messages: say what is protected (immutable / append-only) and the one exception.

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
    RAISE EXCEPTION 'order amounts are immutable except through an amendment of an open order';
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
    RAISE EXCEPTION 'order lines are append-only except through an amendment of an open order';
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

