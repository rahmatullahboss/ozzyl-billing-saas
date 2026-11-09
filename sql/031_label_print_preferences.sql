-- Saved printer defaults belong to each shop, not one browser.
-- Physical label settings remain unchanged for existing shops.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_extra_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
GRANT UPDATE(label_extra_preferences) ON shops TO ozzyl_app;

