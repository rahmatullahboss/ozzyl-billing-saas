-- Candidate forward migration; A00 must admit against the final live lineage.
-- Existing merchants keep their opt-in publication choices; new shops default ON.
ALTER TABLE shops ADD COLUMN storefront_auto_publish BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE shops ALTER COLUMN storefront_auto_publish SET DEFAULT true;
GRANT UPDATE(storefront_auto_publish) ON shops TO ozzyl_app;
