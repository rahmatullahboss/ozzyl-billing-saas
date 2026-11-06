-- Additive size-aware shop print profiles, independent of posted financial records.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS default_printer_type TEXT NOT NULL DEFAULT 'THERMAL';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS paper_template_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_default_template_check;
ALTER TABLE shops ADD CONSTRAINT shops_default_template_check CHECK (default_template IN (
  'classic','minimal','modern','ledger','blue','emerald',
  'pos58_compact','pos58_minimal','pos58_dense','pos58_bold',
  'pos80_classic','pos80_brand','pos80_modern','pos80_itemized',
  'a5_smart','a5_clean','a5_retail',
  'a4_corporate','a4_emerald','a4_ledger','a4_minimal','a4_modern',
  'letter_executive','letter_clean','letter_pro'
));
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_print_printer_type_check;
ALTER TABLE shops ADD CONSTRAINT shops_print_printer_type_check CHECK(default_printer_type IN ('THERMAL','PAGE'));
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_paper_template_preferences_object_check;
ALTER TABLE shops ADD CONSTRAINT shops_paper_template_preferences_object_check CHECK(jsonb_typeof(paper_template_preferences)='object');
-- Existing page-default shops must be classified correctly without changing their actual default paper/template.
UPDATE shops SET default_printer_type=CASE WHEN default_paper IN ('POS58','POS80') THEN 'THERMAL' ELSE 'PAGE' END
 WHERE default_printer_type IS DISTINCT FROM CASE WHEN default_paper IN ('POS58','POS80') THEN 'THERMAL' ELSE 'PAGE' END;
-- Legacy 001 replays REVOKE ALL on every migration; restore 007's column grant as well.
GRANT UPDATE(default_template,default_printer_type,paper_template_preferences) ON shops TO ozzyl_app;
