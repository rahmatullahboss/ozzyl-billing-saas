-- GL259: tenant-scoped Owner-controlled monthly accounting periods.
-- Explicit period state, immutable event history, no outside certification.
-- No app direct table DML. Does NOT enable a journal posting endpoint.
CREATE TABLE gl_accounting_periods (
 shop_id uuid NOT NULL REFERENCES shops(id),
 period_start date NOT NULL,
 status text NOT NULL CHECK(status IN ('OPEN','CLOSED')),
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 last_request_id uuid NOT NULL,
 changed_by uuid NOT NULL REFERENCES users(id),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,period_start),
 CHECK(period_start = date_trunc('month',period_start::timestamp)::date)
);
CREATE TABLE gl_accounting_period_events (
 shop_id uuid NOT NULL REFERENCES shops(id),
 period_start date NOT NULL,
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 request_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('OPEN','CLOSED')),
 reason text NOT NULL CHECK(length(reason) BETWEEN 8 AND 300 AND btrim(reason)=reason),
 actor_id uuid NOT NULL REFERENCES users(id),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,period_start,revision),
 UNIQUE(shop_id,request_id),
 FOREIGN KEY(shop_id,period_start) REFERENCES gl_accounting_periods(shop_id,period_start)
);
CREATE INDEX gl_period_event_recent_idx ON gl_accounting_period_events(shop_id,changed_at DESC);
ALTER TABLE gl_accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_accounting_periods FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_accounting_period_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_accounting_period_events FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_period_owner_scope ON gl_accounting_periods FOR ALL TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY gl_period_event_owner_scope ON gl_accounting_period_events FOR ALL TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_accounting_periods,gl_accounting_period_events FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_period_event_immutable BEFORE UPDATE OR DELETE ON gl_accounting_period_events
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER gl_period_event_no_truncate BEFORE TRUNCATE ON gl_accounting_period_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

CREATE FUNCTION g17_period_list(p_shop uuid,p_before date DEFAULT NULL)
RETURNS SETOF gl_accounting_periods
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $list$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT p.* FROM public.gl_accounting_periods p
   WHERE p.shop_id=p_shop AND (p_before IS NULL OR p.period_start<p_before)
   ORDER BY p.period_start DESC LIMIT 60;
END $list$;
REVOKE ALL ON FUNCTION g17_period_list(uuid,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_period_list(uuid,date) TO ozzyl_app;

CREATE FUNCTION g17_period_events_list(p_shop uuid,p_month date)
RETURNS SETOF gl_accounting_period_events
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $events$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT e.* FROM public.gl_accounting_period_events e
   WHERE e.shop_id=p_shop AND e.period_start=p_month ORDER BY e.revision DESC LIMIT 100;
END $events$;
REVOKE ALL ON FUNCTION g17_period_events_list(uuid,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_period_events_list(uuid,date) TO ozzyl_app;

CREATE FUNCTION g17_period_set(p_shop uuid,p_month date,p_expected bigint,
 p_status text,p_request uuid,p_reason text)
RETURNS SETOF gl_accounting_periods
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $set$
DECLARE v_actor uuid;v_prev public.gl_accounting_periods%ROWTYPE;
 v_after public.gl_accounting_periods%ROWTYPE;v_receipt public.gl_accounting_period_events%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_month IS NULL OR p_month<>date_trunc('month',p_month::timestamp)::date
  OR p_month<DATE '2000-01-01'
  OR p_month>date_trunc('month',(clock_timestamp() AT TIME ZONE 'Asia/Dhaka'))::date
  OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740990
  OR p_status NOT IN ('OPEN','CLOSED') OR p_status IS NULL OR p_request IS NULL
  OR p_reason IS NULL OR length(p_reason) NOT BETWEEN 8 AND 300
  OR btrim(p_reason)<>p_reason
 THEN RAISE EXCEPTION 'G17_PERIOD_INVALID_INPUT' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp() ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_period'),hashtext(p_shop::text||p_month::text));
 SELECT * INTO v_prev FROM public.gl_accounting_periods
  WHERE shop_id=p_shop AND period_start=p_month FOR UPDATE;
 SELECT * INTO v_receipt FROM public.gl_accounting_period_events WHERE shop_id=p_shop AND request_id=p_request;
 IF FOUND THEN
   IF v_receipt.period_start<>p_month OR v_receipt.status<>p_status OR
    v_receipt.reason<>p_reason OR v_receipt.actor_id<>v_actor
    OR v_receipt.revision<>p_expected+1
    OR v_prev.revision<>v_receipt.revision OR v_prev.status<>p_status
   THEN RAISE EXCEPTION 'G17_PERIOD_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_prev;RETURN;
 END IF;
 IF COALESCE(v_prev.revision,0)<>p_expected OR
   (p_expected=0 AND p_status<>'OPEN') OR
   (p_expected>0 AND v_prev.status=p_status)
 THEN RAISE EXCEPTION 'G17_PERIOD_STALE_OR_NO_CHANGE' USING ERRCODE='40001'; END IF;
 IF p_expected=0 THEN
   IF NOT EXISTS(SELECT 1 FROM public.gl_fiscal_policies WHERE shop_id=p_shop)
   THEN RAISE EXCEPTION 'G17_FISCAL_CONFIG_REQUIRED' USING ERRCODE='40001'; END IF;
   INSERT INTO public.gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by)
   VALUES(p_shop,p_month,'OPEN',1,p_request,v_actor) RETURNING * INTO v_after;
 ELSE
   UPDATE public.gl_accounting_periods
    SET status=p_status,revision=revision+1,last_request_id=p_request,
      changed_by=v_actor,changed_at=clock_timestamp()
    WHERE shop_id=p_shop AND period_start=p_month AND revision=p_expected
    RETURNING * INTO v_after;
   IF NOT FOUND THEN RAISE EXCEPTION 'G17_PERIOD_STALE' USING ERRCODE='40001'; END IF;
 END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.gl_accounting_period_events(shop_id,period_start,revision,request_id,status,reason,actor_id)
 VALUES(p_shop,p_month,v_after.revision,p_request,p_status,p_reason,v_actor);
 RETURN NEXT v_after;
END $set$;
REVOKE ALL ON FUNCTION g17_period_set(uuid,date,bigint,text,uuid,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_period_set(uuid,date,bigint,text,uuid,text) TO ozzyl_app;

-- Database-wide posting boundary, including privileged direct inserts.
-- Use a share lock so a concurrently closing Owner period serializes with
-- any future authenticated financial posting transaction.
CREATE FUNCTION g17_journal_period_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE v_status text;
BEGIN
 SELECT p.status INTO v_status FROM public.gl_accounting_periods p
 WHERE p.shop_id=NEW.shop_id
  AND p.period_start=date_trunc('month',NEW.effective_day::timestamp)::date
 FOR SHARE;
 IF NOT FOUND OR v_status<>'OPEN' THEN
   RAISE EXCEPTION 'G17_ACCOUNTING_PERIOD_NOT_OPEN' USING ERRCODE='40001';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION g17_journal_period_guard() FROM PUBLIC,ozzyl_app;
-- Alphabetically precedes the existing journal validator. Both apply.
CREATE TRIGGER gl_journal_00_period_guard BEFORE INSERT ON gl_journal_entries
 FOR EACH ROW EXECUTE FUNCTION g17_journal_period_guard();
