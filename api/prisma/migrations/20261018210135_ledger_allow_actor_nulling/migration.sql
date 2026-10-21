-- Keep the ledger append-only, with one exception: ON DELETE SET NULL
-- clearing actor_user_id when a user account is deleted.
CREATE OR REPLACE FUNCTION "stock_movements_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.actor_user_id IS NULL
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'stock_movements is append-only';
END;
$$ LANGUAGE plpgsql;
