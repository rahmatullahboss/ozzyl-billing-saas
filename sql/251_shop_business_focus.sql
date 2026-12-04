-- V11-04 owner-owned business setup category, advisory only.
-- No feature, payment, stock, staff permission, publication or tax activation.
-- Source of truth on the existing shops table; per-shop optimistic version.
ALTER TABLE shops ADD COLUMN business_focus TEXT NOT NULL DEFAULT 'GENERAL';
ALTER TABLE shops ADD CONSTRAINT shops_business_focus_valid
  CHECK (business_focus IN ('GENERAL','GROCERY','WHOLESALE','PHARMACY','ELECTRONICS','ONLINE'));
ALTER TABLE shops ADD COLUMN business_focus_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shops ADD CONSTRAINT shops_business_focus_version_bounds CHECK (business_focus_version>=0 AND business_focus_version<2147483647);
GRANT UPDATE(business_focus,business_focus_version) ON shops TO ozzyl_app;
