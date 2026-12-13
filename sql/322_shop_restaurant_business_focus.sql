-- Extend the existing shop focus only; no capability, stock, tax or permission mutation.
ALTER TABLE shops DROP CONSTRAINT shops_business_focus_valid;
ALTER TABLE shops ADD CONSTRAINT shops_business_focus_valid
 CHECK (business_focus IN ('GENERAL','GROCERY','WHOLESALE','PHARMACY','ELECTRONICS','ONLINE','RESTAURANT','FASHION'));
