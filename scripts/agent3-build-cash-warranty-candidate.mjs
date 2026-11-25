/**
 * Deterministic QA-only static SQL successor generator for exact A00 source.
 * Run after checkout matches 42668a5 + b49822c merge. NEVER edits 87 ledger.
 */
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const base=readFileSync('sql/candidates/agent2_g16_claim_funded_same_tx_issuer_UNNUMBERED.sql','utf8');
const original=readFileSync('sql/candidates/agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql','utf8');
const hash=x=>createHash('sha256').update(x).digest('hex');
function functionBody(src,name,tag){
 const options=['CREATE OR REPLACE FUNCTION public.'+name+'(', 'CREATE FUNCTION public.'+name+'('];
 const found=options.map(v=>({value:v,index:src.indexOf(v)})).find(x=>x.index>=0);
 if(!found)throw Error('missing '+name);
 const match=new RegExp('\\nEND\\s*;?\\s*\\$'+tag+'\\$;','g');
 match.lastIndex=found.index;
 const end=match.exec(src);
 if(!end)throw Error('missing end '+name);
 return src.slice(found.index,end.index+end[0].length)
   .replace(/^CREATE FUNCTION /,'CREATE OR REPLACE FUNCTION ');
}
function repl(source,needle,to,tag){
 const hits=source.split(needle).length-1;
 if(hits===1)return source.replace(needle,to);
 const special=new Set([36,40,41,42,43,46,63,91,92,93,94,123,124,125]);
 const escape=v=>Array.from(v).map(ch=>special.has(ch.charCodeAt(0))?String.fromCharCode(92)+ch:ch).join('');
 const tolerant=new RegExp(needle.trim().split(/\s+/).map(escape).join(String.fromCharCode(92)+'s+'),'g');
 const matches=[...source.matchAll(tolerant)];
 if(matches.length!==1)throw Error('expected once '+tag+' got '+hits+' tolerant '+matches.length);
 return source.replace(tolerant,to);
}
let partial=functionBody(base,'g16_apply_original_partial_return','');
partial=repl(partial,
 `SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return;`,
 `SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return AND method='EXCHANGE_CREDIT';`,
 'original split refund locator');
partial=repl(partial,
 `OR f.amount_minor<>r.refund_minor OR f.refund_branch_id IS NULL OR NOT(`,
 `OR f.refund_branch_id IS NULL OR NOT(`,
 'original refund amount exact prior rule');
partial=repl(partial,
 `AND f.amount_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
        AND NOT EXISTS(SELECT 1 FROM public.refund_records h WHERE h.shop_id=p_shop
          AND h.invoice_id=p_invoice AND h.id<>f.id)`,
 `AND r.refund_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
         AND f.amount_minor>0 AND f.amount_minor<=r.refund_minor
         AND (
          (f.amount_minor=r.refund_minor AND
           (SELECT count(*) FROM public.refund_records h WHERE h.shop_id=p_shop
            AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=1)
          OR
          (f.amount_minor<r.refund_minor
           AND (SELECT count(*) FROM public.refund_records h WHERE h.shop_id=p_shop
            AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=2
           AND EXISTS(SELECT 1 FROM public.refund_records cash
             WHERE cash.shop_id=p_shop AND cash.invoice_id=p_invoice
               AND cash.partial_return_id=p_return AND cash.method='CASH'
               AND cash.actor_user_id=p_actor
               AND cash.original_cashier_user_id=i.cashier_user_id
               AND cash.refund_branch_id=i.issue_branch_id
               AND cash.amount_minor=r.refund_minor-f.amount_minor
               AND cash.xmin::text=pg_current_xact_id()::text))
         )`,
 'original refund split validation');
let physical=functionBody(base,'g16_apply_approved_warranty_nonstock_return','g');
physical=repl(physical,
 `v_cashier uuid;v_branch uuid;`,
 `v_cashier uuid;v_branch uuid;v_replacement_price bigint;v_internal bigint;v_cash bigint;v_cash_id uuid;`,
 'physical vars');
physical=repl(physical,
 `IF NOT FOUND OR v_refund_minor<0 OR v_branch IS NULL`,
 `SELECT price.unit_price_minor::bigint INTO v_replacement_price
     FROM public.electronics_serial_units unit
     JOIN public.catalog_products price ON price.shop_id=unit.shop_id AND price.id=unit.product_id
     WHERE unit.shop_id=p_shop AND unit.id=p_new_unit AND unit.state='AVAILABLE'
       AND price.active AND price.track_stock AND price.unit_code='PCS';
  IF v_replacement_price IS NULL OR v_replacement_price<=0
  THEN RAISE EXCEPTION 'G16_WARRANTY_CASH_REPLACEMENT_PRICE_REQUIRED' USING ERRCODE='23514'; END IF;
  v_internal:=LEAST(v_refund_minor,v_replacement_price);
  v_cash:=v_refund_minor-v_internal;
  IF NOT FOUND OR v_refund_minor<0 OR v_branch IS NULL`,
 'physical exact selected catalog price');
physical=repl(physical,
 `VALUES(p_shop,v_invoice,p_actor,v_cashier,v_id,v_refund_minor,
     'EXCHANGE_CREDIT',p_reason,'WARRANTY-G10-'||p_claim::text,v_branch)`,
 `VALUES(p_shop,v_invoice,p_actor,v_cashier,v_id,v_internal,
      'EXCHANGE_CREDIT',p_reason,'WARRANTY-G10-'||p_claim::text,v_branch)`,
 'physical internal credit <= replacement');
physical=repl(physical,
 `RETURNING id INTO v_refund_id;
 END IF;
 SELECT public.g16_apply_original_partial_return(`,
 `RETURNING id INTO v_refund_id;
    IF v_cash>0 THEN
      INSERT INTO public.refund_records(
        shop_id,invoice_id,actor_user_id,original_cashier_user_id,
        partial_return_id,amount_minor,method,reason,reference,refund_branch_id)
      VALUES(p_shop,v_invoice,p_actor,v_cashier,v_id,v_cash,
        'CASH',p_reason,'WARRANTY-CASH-'||p_claim::text,v_branch)
      RETURNING id INTO v_cash_id;
    END IF;
  END IF;
  SELECT public.g16_apply_original_partial_return(`,
 'physical cash recorded source');
physical=repl(physical,
 `'originalRefundId',v_refund_id,'paidBackedMinor',v_refund_minor,`,
 `'originalRefundId',v_refund_id,'paidBackedMinor',v_refund_minor,
    'cashRefundId',v_cash_id,'cashRefundMinor',v_cash,`,
 'physical receipt cash split');
let before=functionBody(base,'g10_assert_exchange_writer','g10');
before=repl(before,
 `AND r.refund_minor=NEW.amount_minor
      AND NEW.amount_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))`,
 `AND r.refund_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
       AND NEW.amount_minor BETWEEN 1 AND r.refund_minor`,
 'G10 internal amount guard');
before=repl(before,
 `AND NEW.amount_minor=r.refund_minor
       AND NEW.amount_minor<=new_i.total_minor`,
 `AND NEW.amount_minor<=r.refund_minor
       AND NEW.amount_minor<=new_i.total_minor`,
 'G10 replacement matching');
let allocation=functionBody(base,'g10_assert_exchange_allocation','g10');
allocation=repl(allocation,
 `AND NEW.allocated_minor=r.refund_minor
           AND NEW.allocated_minor=f.amount_minor`,
 `AND NEW.allocated_minor+
             COALESCE((SELECT sum(l.physically_disbursed_minor)
               FROM public.g10_exchange_cash_refund_links l
               WHERE l.shop_id=NEW.shop_id
                 AND l.original_return_id=NEW.original_return_id),0)
             =r.refund_minor
           AND NEW.allocated_minor=f.amount_minor`,
 'deferred original actor authorization with cash');
let pair=functionBody(base,'g16_post_funded_claim_original_g10_pair','pair');
pair=repl(pair,
 `v_paid bigint;v_refund uuid;v_payment uuid;v_alloc uuid;`,
 `v_paid bigint;v_internal bigint;v_cash bigint;v_refund uuid;v_payment uuid;v_alloc uuid;`,
 'pair amounts');
pair=repl(pair,
 `OR replacement.total_minor<ret.refund_minor`,
 `OR replacement.total_minor<=0`,
 'pair replacement amount');
pair=repl(pair,
 `v_paid:=GREATEST(0,oldinv.paid_minor-(oldinv.total_minor-ret.credit_minor));
  IF v_paid<=0 OR v_paid<>ret.refund_minor OR v_paid>replacement.total_minor`,
 `v_paid:=GREATEST(0,oldinv.paid_minor-(oldinv.total_minor-ret.credit_minor));
  v_internal:=LEAST(v_paid,replacement.total_minor);
  v_cash:=v_paid-v_internal;
  IF v_paid<=0 OR v_paid<>ret.refund_minor OR v_internal<=0
    OR v_internal>replacement.total_minor`,
 'pair funded split plan');
pair=repl(pair,
 `AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=v_paid`,
 `AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=v_internal`,
 'pair internal refund amount');
pair=repl(pair,
 `AND f.actor_user_id=p_actor AND f.xmin::text=pg_current_xact_id()::text;
  IF NOT FOUND OR (SELECT count(*) FROM public.refund_records
       WHERE shop_id=p_shop AND invoice_id=oldinv.id)<>1`,
 `AND f.actor_user_id=p_actor AND f.xmin::text=pg_current_xact_id()::text;
  IF NOT FOUND OR
    (SELECT count(*) FROM public.refund_records
     WHERE shop_id=p_shop AND invoice_id=oldinv.id)
      <>(CASE WHEN v_cash>0 THEN 2 ELSE 1 END)
    OR (v_cash>0 AND NOT EXISTS(SELECT 1 FROM public.refund_records cash
      WHERE cash.shop_id=p_shop AND cash.invoice_id=oldinv.id
       AND cash.partial_return_id=p_return AND cash.method='CASH'
       AND cash.amount_minor=v_cash AND cash.actor_user_id=p_actor
       AND cash.xmin::text=pg_current_xact_id()::text))`,
 'pair exact two refund witnesses');
pair=repl(pair,`VALUES(p_shop,p_new_invoice,'EXCHANGE_CREDIT',v_paid,`,
 `VALUES(p_shop,p_new_invoice,'EXCHANGE_CREDIT',v_internal,`,'pair payment 1500');
pair=repl(pair,`WHERE shop_id=p_shop AND id=p_new_invoice AND status='POSTED'
    AND paid_minor=0 AND total_minor>=v_paid;`,
 `WHERE shop_id=p_shop AND id=p_new_invoice AND status='POSTED'
    AND paid_minor=0 AND total_minor>=v_internal;`,'pair update due');
pair=repl(pair,`UPDATE public.invoices SET paid_minor=paid_minor+v_paid,`,
 `UPDATE public.invoices SET paid_minor=paid_minor+v_internal,`,'pair paid delta');
pair=repl(pair,
 `VALUES(p_shop,oldinv.id,p_return,v_refund,p_new_invoice,v_payment,p_actor,v_paid)`,
 `VALUES(p_shop,oldinv.id,p_return,v_refund,p_new_invoice,v_payment,p_actor,v_internal)`,
 'pair canonical allocation');
pair=repl(pair,`'originalInternalAllocationId',v_alloc,'internalCreditMinor',v_paid,`,
 `'originalInternalAllocationId',v_alloc,'internalCreditMinor',v_internal,`,'pair receipt');
let finalize=functionBody(base,'g16_finalize_funded_claim_original_invoice','fin');
finalize=repl(finalize,
 `AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=v_source.refund_minor`,
 `AND f.method='EXCHANGE_CREDIT' AND f.amount_minor>0
     AND f.amount_minor<=v_source.refund_minor`,
 'finalize recorded internal');
finalize=repl(finalize,
 `AND a.allocated_minor=v_source.refund_minor
        AND a.actor_user_id=p_actor`,
 `AND a.allocated_minor=(SELECT amount_minor FROM public.refund_records
          WHERE shop_id=p_shop AND id=v_refund)
        AND a.actor_user_id=p_actor`,
 'finalize internal G10');
finalize=repl(finalize,
 `AND p.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_ORIGINAL_G10_SOURCE_REQUIRED'`,
 `AND p.xmin::text=pg_current_xact_id()::text
        AND a.allocated_minor+
          COALESCE((SELECT sum(l.physically_disbursed_minor)
            FROM public.g10_exchange_cash_refund_links l
            WHERE l.shop_id=p_shop AND l.allocation_id=a.id),0)=v_source.refund_minor)
  THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_ORIGINAL_G10_SOURCE_REQUIRED'`,
 'finalize cash link proof');
let sql=`-- Agent 3 / Agent 2 synchronized cash downgrade, QA-ONLY, UNNUMBERED.
-- Preserve all historical 87 registered migration bytes. A00 must review
-- privileges, guards, numbering and independent acceptance before admission.
-- Original 038 payout is executed by its unchanged confirm_physical_cash_refund
-- function in the SAME PoolClient transaction, never via detached LOGIN.
BEGIN;
DO $gate$ BEGIN
 IF to_regprocedure('public.g16_post_funded_claim_original_g10_pair(uuid,uuid,uuid,uuid,uuid,text,bigint)') IS NULL
 OR to_regprocedure('public.confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)') IS NULL
 OR to_regclass('public.g10_exchange_cash_refund_links') IS NULL
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_ORIGINAL_SCHEMA_UNAVAILABLE'; END IF;
 IF pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER')
 OR pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER')
 OR pg_has_role('ozzyl_app','ozzyl_exchange_writer','MEMBER')
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster'
   AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_PRIVILEGE_INVALID' USING ERRCODE='42501'; END IF;
END $gate$;
-- Only the existing original G16 NOLOGIN poster receives call capability to
-- the original 038 restricted SECURITY DEFINER command, never ozzyl_app.
GRANT EXECUTE ON FUNCTION public.confirm_physical_cash_refund(
 uuid,uuid,uuid,uuid,bigint,text,text) TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.cash_refund_payouts,public.cash_shifts TO ozzyl_g16_bill_poster;
GRANT INSERT(shop_id,allocation_id,original_return_id,cash_refund_id,
 physical_payout_id,physically_disbursed_minor)
 ON public.g10_exchange_cash_refund_links TO ozzyl_g16_bill_poster;
CREATE POLICY agent3_warranty_poster_cash_link_insert
 ON public.g10_exchange_cash_refund_links FOR INSERT TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
`;
sql+='\n'+[partial,physical,before,allocation,pair,finalize].join('\n\n')+'\n';
sql+=`
-- Single authenticated protected payout entry: original 038 cash shift/drawer,
-- original 103 split link, original G10 pair and exact warranty/actor evidence.
CREATE FUNCTION public.g16_execute_funded_warranty_cash_split(
 p_shop uuid,p_claim uuid,p_return uuid,p_original_refund uuid,
 p_allocation uuid,p_actor uuid,p_session text,p_epoch bigint,
 p_shift uuid,p_reason text,p_reference text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $cash$
DECLARE v_return record;v_pair record;v_original record;v_cash record;
 v_shift record;v_expected bigint;v_payout record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM
  NULLIF(current_setting('app.shop_id',true),'')::uuid
 OR p_shift IS NULL OR length(btrim(COALESCE(p_reason,''))) NOT BETWEEN 12 AND 300
 OR length(btrim(COALESCE(p_reference,''))) NOT BETWEEN 8 AND 120
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_OWNER_PRINCIPAL_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority
 WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FUNDED_CASH_AUTHORITY_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT r.*,r.xmin::text AS xid INTO v_return
 FROM public.invoice_order_partial_returns r
 WHERE r.shop_id=p_shop AND r.id=p_return
  AND r.warranty_exchange_claim_id=p_claim AND r.actor_user_id=p_actor;
 IF NOT FOUND OR v_return.xid IS DISTINCT FROM pg_current_xact_id()::text
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT i.* INTO v_original FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=v_return.invoice_id
  AND i.tracked_order AND i.status='POSTED' FOR UPDATE;
 SELECT a.* INTO v_pair FROM public.g10_exchange_allocations a
 WHERE a.shop_id=p_shop AND a.id=p_allocation
  AND a.original_return_id=p_return AND a.original_invoice_id=v_original.id
  AND a.original_refund_id=p_original_refund AND a.actor_user_id=p_actor
  AND a.xmin::text=pg_current_xact_id()::text;
 IF v_original.id IS NULL OR v_pair.id IS NULL OR v_pair.allocated_minor<=0
 OR v_return.credit_minor<>v_original.total_minor
 OR v_return.refund_minor<>v_original.paid_minor
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_ORIGINAL_PAIR_MISSING' USING ERRCODE='23514'; END IF;
 v_expected:=v_return.refund_minor-v_pair.allocated_minor;
 IF v_expected<=0 OR v_pair.allocated_minor+v_expected<>v_original.paid_minor
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_AMOUNT_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT r.*,r.xmin::text AS xid INTO v_cash FROM public.refund_records r
 WHERE r.shop_id=p_shop AND r.invoice_id=v_original.id
  AND r.partial_return_id=p_return AND r.method='CASH'
  AND r.amount_minor=v_expected AND r.actor_user_id=p_actor
  AND r.original_cashier_user_id=v_original.cashier_user_id
  AND r.refund_branch_id=v_original.issue_branch_id;
 IF NOT FOUND OR v_cash.xid IS DISTINCT FROM pg_current_xact_id()::text
 OR EXISTS(SELECT 1 FROM public.cash_refund_payouts
   WHERE shop_id=p_shop AND refund_record_id=v_cash.id)
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_SOURCE_MISSING' USING ERRCODE='23514'; END IF;
 SELECT s.* INTO v_shift FROM public.cash_shifts s
 WHERE s.shop_id=p_shop AND s.id=p_shift AND s.status='OPEN'
  AND s.branch_id=v_original.issue_branch_id;
 IF NOT FOUND OR NOT EXISTS(
  SELECT 1 FROM public.memberships m
   WHERE m.shop_id=p_shop AND m.user_id=v_shift.cashier_user_id
    AND m.active AND m.invite_revoked_at IS NULL
    AND m.role IN('OWNER','CASHIER'))
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_SHIFT_OWNER_INVALID' USING ERRCODE='23514'; END IF;
 -- Original 038 writes cash_refund_payouts + same-ID cash_drawer_events + audit
 -- and serializes drawer funds; this call is NOT a fabricated amount indicator.
 PERFORM set_config('app.g16_cash_refund_session_hash',p_session,true);
 SELECT payout_id,event_id,paid_at INTO v_payout
 FROM public.confirm_physical_cash_refund(
  p_shop,v_cash.id,p_shift,p_actor,v_expected,p_reason,p_reference);
 IF v_payout.payout_id IS NULL OR v_payout.payout_id<>v_payout.event_id
 THEN RAISE EXCEPTION 'G16_FUNDED_CASH_038_PAYOUT_NOT_EXECUTED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.g10_exchange_cash_refund_links(
 shop_id,allocation_id,original_return_id,cash_refund_id,
 physical_payout_id,physically_disbursed_minor)
 VALUES(p_shop,p_allocation,p_return,v_cash.id,v_payout.payout_id,v_expected);
 RETURN jsonb_build_object('cashRefundId',v_cash.id,
  'physicalPayoutId',v_payout.payout_id,'drawerEventId',v_payout.event_id,
  'cashShiftId',p_shift,'physicalCashRefundMinor',v_expected,
  'internalCreditMinor',v_pair.allocated_minor,
  'cashPhysicallyDisbursed',true,'postingAllowed',false,'commitCertified',false);
END $cash$;
ALTER FUNCTION public.g16_execute_funded_warranty_cash_split(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)
 OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_execute_funded_warranty_cash_split(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_execute_funded_warranty_cash_split(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text) TO ozzyl_app;
COMMIT;
`;
const dest='sql/candidates/agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql';
writeFileSync(dest,sql);
console.log('G16_FUNDED_CASH_SQL_CANDIDATE_CREATED',JSON.stringify({dest,bytes:sql.length,sha256:hash(sql)}));
