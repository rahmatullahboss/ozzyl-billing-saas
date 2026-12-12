-- 308 CRM-01 lead capture (bounded, non-posting). No marketing automation.
CREATE TABLE crm_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id UUID NULL,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  phone TEXT NOT NULL CHECK (char_length(trim(phone)) BETWEEN 8 AND 20),
  source TEXT NOT NULL CHECK (char_length(trim(source)) BETWEEN 1 AND 60),
  status TEXT NOT NULL CHECK (status IN ('new','contacted','qualified','won','lost')),
  next_follow_up_at TIMESTAMPTZ NULL,
  note TEXT NULL CHECK (note IS NULL OR char_length(trim(note)) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
CREATE INDEX crm_leads_shop_status_idx ON crm_leads(shop_id,status,updated_at DESC,id DESC);

ALTER TABLE crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_leads FORCE ROW LEVEL SECURITY;
CREATE POLICY crm_leads_shop_rls ON crm_leads
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.crm_leads TO ozzyl_app;
GRANT UPDATE(customer_id, name, phone, source, status, next_follow_up_at, note, updated_at) ON public.crm_leads TO ozzyl_app;
