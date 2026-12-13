-- One canonical expense for each approved monthly payroll. No duplicate GL writer.
ALTER TABLE public.hr_payroll_revisions ADD CONSTRAINT hr_payroll_revision_shop_id_unique UNIQUE(shop_id,id);
CREATE TABLE public.hr_payroll_expense_links(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 payroll_id uuid NOT NULL,
 expense_id uuid NOT NULL,
 deduction_treatment text NOT NULL CHECK(deduction_treatment IN ('NONE','NON_PAYABLE_REDUCTION')),
 review_reason text NOT NULL CHECK(length(btrim(review_reason)) BETWEEN 8 AND 300),
 actor_snapshot uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(shop_id,payroll_id), UNIQUE(shop_id,expense_id),
 FOREIGN KEY(shop_id,payroll_id) REFERENCES public.hr_payroll_revisions(shop_id,id),
 FOREIGN KEY(shop_id,expense_id) REFERENCES public.expenses(shop_id,id)
);
ALTER TABLE public.hr_payroll_expense_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payroll_expense_links FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payroll_expense_shop_rls ON public.hr_payroll_expense_links
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.hr_payroll_expense_links FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.hr_payroll_expense_links TO ozzyl_app;
CREATE FUNCTION public.hr_payroll_expense_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p public.hr_payroll_revisions%ROWTYPE; e public.expenses%ROWTYPE;
BEGIN
 SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND id=NEW.payroll_id;
 SELECT * INTO e FROM public.expenses WHERE shop_id=NEW.shop_id AND id=NEW.expense_id FOR UPDATE;
 IF p.id IS NULL OR e.id IS NULL OR p.status<>'APPROVED' OR e.status<>'ACTIVE'
 OR e.amount_minor<>p.base_minor+p.earnings_minor-p.deductions_minor
 OR e.paid_to IS DISTINCT FROM p.employee_name
 OR date_trunc('month',e.spent_on)::date<>p.period
 OR e.spent_on>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR (p.deductions_minor=0 AND NEW.deduction_treatment<>'NONE')
 OR (p.deductions_minor>0 AND NEW.deduction_treatment<>'NON_PAYABLE_REDUCTION')
 THEN RAISE EXCEPTION 'PAYROLL_EXPENSE_MISMATCH' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.expense_payments ep WHERE ep.shop_id=e.shop_id AND ep.expense_id=e.id
 AND (ep.paid_on<e.spent_on OR ep.paid_on>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR (ep.method<>'CASH' AND length(btrim(COALESCE(ep.reference,'')))=0)))
 OR e.paid_minor<>(SELECT COALESCE(sum(amount_minor),0) FROM public.expense_payments WHERE shop_id=e.shop_id AND expense_id=e.id)
 THEN RAISE EXCEPTION 'PAYROLL_PAYMENT_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hr_payroll_expense_link_guard BEFORE INSERT ON public.hr_payroll_expense_links FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_expense_link_guard();
CREATE FUNCTION public.hr_linked_expense_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.hr_payroll_expense_links WHERE shop_id=OLD.shop_id AND expense_id=OLD.id) THEN
 IF (NEW.shop_id,NEW.id,NEW.category_id,NEW.title,NEW.paid_to,NEW.note,NEW.amount_minor,NEW.spent_on,NEW.status,NEW.created_by)
 IS DISTINCT FROM (OLD.shop_id,OLD.id,OLD.category_id,OLD.title,OLD.paid_to,OLD.note,OLD.amount_minor,OLD.spent_on,OLD.status,OLD.created_by)
 OR NEW.paid_minor<OLD.paid_minor THEN RAISE EXCEPTION 'PAYROLL_LINKED_EXPENSE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hr_linked_expense_guard BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.hr_linked_expense_guard();
CREATE FUNCTION public.hr_linked_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE spent date;
BEGIN
 -- Serialize with linking an existing expense and the canonical payment writer.
 SELECT spent_on INTO spent FROM public.expenses WHERE shop_id=NEW.shop_id AND id=NEW.expense_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.hr_payroll_expense_links WHERE shop_id=NEW.shop_id AND expense_id=NEW.expense_id)
 AND (NEW.paid_on<spent OR NEW.paid_on>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR (NEW.method<>'CASH' AND (length(btrim(COALESCE(NEW.reference,'')))=0 OR EXISTS(SELECT 1 FROM public.expense_payments ep WHERE ep.shop_id=NEW.shop_id AND ep.expense_id=NEW.expense_id AND ep.method=NEW.method AND btrim(ep.reference)=btrim(NEW.reference)))))
 THEN RAISE EXCEPTION 'PAYROLL_PAYMENT_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hr_linked_payment_guard BEFORE INSERT ON public.expense_payments FOR EACH ROW EXECUTE FUNCTION public.hr_linked_payment_guard();
CREATE FUNCTION public.hr_linked_expense_conservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid; eid uuid; total bigint;
BEGIN
 sid:=NEW.shop_id;
 IF TG_TABLE_NAME='expenses' THEN eid:=NEW.id; ELSE eid:=NEW.expense_id; END IF;
 IF EXISTS(SELECT 1 FROM public.hr_payroll_expense_links WHERE shop_id=sid AND expense_id=eid) THEN
 SELECT paid_minor INTO total FROM public.expenses WHERE shop_id=sid AND id=eid;
 IF total IS DISTINCT FROM (SELECT COALESCE(sum(amount_minor),0) FROM public.expense_payments WHERE shop_id=sid AND expense_id=eid)
 THEN RAISE EXCEPTION 'PAYROLL_PAYMENT_CONSERVATION' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER hr_linked_expense_conservation AFTER UPDATE ON public.expenses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hr_linked_expense_conservation();
CREATE CONSTRAINT TRIGGER hr_linked_payment_conservation AFTER INSERT ON public.expense_payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hr_linked_expense_conservation();
