-- Independent, owner-selected invoice appearance. Posted billing values remain immutable.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS default_template TEXT NOT NULL DEFAULT 'classic';
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_default_template_check;
ALTER TABLE shops ADD CONSTRAINT shops_default_template_check
  CHECK (default_template IN ('classic','minimal','modern','ledger','blue','emerald'));
GRANT UPDATE(default_template) ON shops TO ozzyl_app;
