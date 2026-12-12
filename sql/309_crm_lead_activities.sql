-- 309 CRM-01 lead activity/follow-up log (bounded, non-posting). No SMS/automation.
CREATE TABLE crm_lead_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('NOTE','CALL','MEETING','FOLLOW_UP')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 1000),
  happened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  FOREIGN KEY (shop_id, lead_id) REFERENCES crm_leads(shop_id, id) ON DELETE CASCADE
);
CREATE INDEX crm_lead_activities_shop_lead_idx ON crm_lead_activities(shop_id,lead_id,happened_at DESC,id DESC);

ALTER TABLE crm_lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_lead_activities FORCE ROW LEVEL SECURITY;
CREATE POLICY crm_lead_activities_shop_rls ON crm_lead_activities
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.crm_lead_activities TO ozzyl_app;
