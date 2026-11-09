-- 036: cashier-specific opt-in physical cash drawer shifts (G03 Phase I).
-- Financial source rows are immutable; a drawer event is never bank settlement.
ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payments_drawer_identity
  UNIQUE(shop_id,id);

CREATE TABLE cash_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  cashier_user_id UUID NOT NULL REFERENCES users(id),
  opened_by UUID NOT NULL REFERENCES users(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  opening_float_minor BIGINT NOT NULL CHECK(opening_float_minor BETWEEN 0 AND 9007199254740991),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES users(id),
  closing_note TEXT,
  counted_cash_minor BIGINT CHECK(counted_cash_minor BETWEEN 0 AND 9007199254740991),
  expected_cash_minor BIGINT CHECK(expected_cash_minor BETWEEN 0 AND 9007199254740991),
  variance_minor BIGINT CHECK(variance_minor BETWEEN -9007199254740991 AND 9007199254740991),
  collected_cash_minor BIGINT CHECK(collected_cash_minor BETWEEN 0 AND 9007199254740991),
  cash_refunds_minor BIGINT CHECK(cash_refunds_minor BETWEEN 0 AND 9007199254740991),
  cash_paid_out_minor BIGINT CHECK(cash_paid_out_minor BETWEEN 0 AND 9007199254740991),
  cash_topups_minor BIGINT CHECK(cash_topups_minor BETWEEN 0 AND 9007199254740991),
  CHECK(
    (status='OPEN' AND closed_at IS NULL AND closed_by IS NULL AND closing_note IS NULL AND
      counted_cash_minor IS NULL AND expected_cash_minor IS NULL AND variance_minor IS NULL AND
      collected_cash_minor IS NULL AND cash_refunds_minor IS NULL AND cash_paid_out_minor IS NULL AND cash_topups_minor IS NULL)
    OR
    (status='CLOSED' AND closed_at IS NOT NULL AND closed_by IS NOT NULL AND
      counted_cash_minor IS NOT NULL AND expected_cash_minor IS NOT NULL AND variance_minor IS NOT NULL AND
      collected_cash_minor IS NOT NULL AND cash_refunds_minor IS NOT NULL AND
      cash_paid_out_minor IS NOT NULL AND cash_topups_minor IS NOT NULL AND
      char_length(btrim(closing_note)) BETWEEN 5 AND 300)
  ),
  CHECK(variance_minor IS NULL OR variance_minor=counted_cash_minor-expected_cash_minor),
  UNIQUE(shop_id,id), UNIQUE(shop_id,id,cashier_user_id)
);
CREATE UNIQUE INDEX cash_shifts_one_open_per_cashier
  ON cash_shifts(shop_id,cashier_user_id) WHERE status='OPEN';
CREATE INDEX cash_shifts_shop_recent ON cash_shifts(shop_id,opened_at DESC,id DESC);

CREATE TABLE cash_drawer_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  shift_id UUID NOT NULL,
  cashier_user_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  event_kind TEXT NOT NULL CHECK(event_kind IN (
    'CASH_SALE','CASH_COLLECTION','CASH_REFUND','CASH_PAID_OUT','CASH_TOPUP')),
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  invoice_payment_id UUID,
  reference TEXT CHECK(reference IS NULL OR char_length(btrim(reference)) BETWEEN 1 AND 120),
  reason TEXT CHECK(reason IS NULL OR char_length(btrim(reason)) BETWEEN 5 AND 300),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,shift_id,cashier_user_id)
    REFERENCES cash_shifts(shop_id,id,cashier_user_id),
  FOREIGN KEY(shop_id,invoice_payment_id)
    REFERENCES invoice_payments(shop_id,id),
  CHECK(
    (event_kind IN ('CASH_SALE','CASH_COLLECTION') AND invoice_payment_id IS NOT NULL AND reason IS NULL)
    OR
    (event_kind IN ('CASH_REFUND','CASH_PAID_OUT','CASH_TOPUP') AND invoice_payment_id IS NULL AND reason IS NOT NULL)
  ),
  UNIQUE(shop_id,id)
);
CREATE UNIQUE INDEX cash_drawer_one_payment_event
  ON cash_drawer_events(shop_id,invoice_payment_id) WHERE invoice_payment_id IS NOT NULL;
CREATE INDEX cash_drawer_events_shift_order
  ON cash_drawer_events(shop_id,shift_id,recorded_at,id);

ALTER TABLE cash_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_shifts FORCE ROW LEVEL SECURITY;
CREATE POLICY cash_shifts_tenant ON cash_shifts FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE cash_drawer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_drawer_events FORCE ROW LEVEL SECURITY;
CREATE POLICY cash_drawer_events_tenant ON cash_drawer_events FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON cash_shifts,cash_drawer_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON cash_shifts TO ozzyl_app;
GRANT UPDATE(status,closed_at,closed_by,closing_note,counted_cash_minor,expected_cash_minor,
  variance_minor,collected_cash_minor,cash_refunds_minor,cash_paid_out_minor,cash_topups_minor)
  ON cash_shifts TO ozzyl_app;
GRANT SELECT,INSERT ON cash_drawer_events TO ozzyl_app;
-- No cash_drawer_events UPDATE/DELETE. No adjustment to original invoice/payment rows.

-- Database-level one-way finality; even a privileged alternate application writer
-- must not silently rewrite a previously closed drawer.
CREATE FUNCTION reject_cash_shift_reopen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='CLOSED' THEN
    RAISE EXCEPTION 'Closed cash shifts are immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status<>'CLOSED' OR
     NEW.id IS DISTINCT FROM OLD.id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id OR
     NEW.cashier_user_id IS DISTINCT FROM OLD.cashier_user_id OR
     NEW.opened_by IS DISTINCT FROM OLD.opened_by OR
     NEW.opened_at IS DISTINCT FROM OLD.opened_at OR
     NEW.opening_float_minor IS DISTINCT FROM OLD.opening_float_minor THEN
    RAISE EXCEPTION 'Open cash shift can only transition to CLOSED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_shift_one_way_close BEFORE UPDATE ON cash_shifts
  FOR EACH ROW EXECUTE FUNCTION reject_cash_shift_reopen();

-- A drawer source event may only be appended to an OPEN shift. Locking the
-- shift in the trigger serializes alternate app inserts with close snapshots.
CREATE FUNCTION cash_drawer_open_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE active_status TEXT;
BEGIN
  SELECT status INTO active_status FROM cash_shifts
    WHERE shop_id=NEW.shop_id AND id=NEW.shift_id
      AND cashier_user_id=NEW.cashier_user_id FOR UPDATE;
  IF active_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'Cash drawer shift is not open' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_drawer_open_guard BEFORE INSERT ON cash_drawer_events
  FOR EACH ROW EXECUTE FUNCTION cash_drawer_open_event_guard();
