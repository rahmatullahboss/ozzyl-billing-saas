-- 036: cash drawer source evidence hardening. Never rewrite deployed/committed
-- migration 035. Sources are authenticated payment records, not client labels.
CREATE FUNCTION cash_drawer_verify_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_payment RECORD;
  actor_role TEXT;
BEGIN
  IF NEW.event_kind IN ('CASH_SALE','CASH_COLLECTION') THEN
    SELECT p.method,p.amount_minor,p.received_by,
           i.cashier_user_id,i.tracked_order
      INTO source_payment
      FROM invoice_payments p
      JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      WHERE p.shop_id=NEW.shop_id AND p.id=NEW.invoice_payment_id;

    IF NOT FOUND OR source_payment.method IS DISTINCT FROM 'CASH'
      OR source_payment.amount_minor IS DISTINCT FROM NEW.amount_minor
      OR COALESCE(source_payment.received_by,source_payment.cashier_user_id)
           IS DISTINCT FROM NEW.cashier_user_id
      OR (NEW.event_kind='CASH_SALE' AND source_payment.tracked_order IS DISTINCT FROM FALSE)
      OR (NEW.event_kind='CASH_COLLECTION' AND source_payment.tracked_order IS DISTINCT FROM TRUE)
    THEN
      RAISE EXCEPTION 'Cash drawer event does not match original cash payment evidence'
        USING ERRCODE='23514';
    END IF;
  ELSIF NEW.event_kind IN ('CASH_TOPUP','CASH_PAID_OUT') THEN
    SELECT m.role INTO actor_role
      FROM memberships m
      WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
        AND m.active=true AND m.invite_revoked_at IS NULL;
    IF actor_role IS DISTINCT FROM 'OWNER' THEN
      RAISE EXCEPTION 'Manual cash drawer adjustment requires active shop owner'
        USING ERRCODE='23514';
    END IF;
  ELSE
    -- Cash refund receipts are recorded-only, not proof that money actually
    -- left a given physical till. Avoid inventing an attributed refund.
    RAISE EXCEPTION 'Cash refund drawer event requires a separately certified source'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_drawer_source_guard BEFORE INSERT ON cash_drawer_events
  FOR EACH ROW EXECUTE FUNCTION cash_drawer_verify_source();
