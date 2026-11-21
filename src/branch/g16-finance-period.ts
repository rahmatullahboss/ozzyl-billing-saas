import type {G16Principal,G16Tx} from './g16-common.js';
import {g16BranchTx,g16Fail,g16PrincipalTx} from './g16-common.js';

export const FINANCE_EVENT_KINDS=[
  'INVOICE_ISSUED','INVOICE_VOIDED','RETURN_CREDIT','CASH_COLLECTION_RECORDED',
  'MANUAL_NONCASH_COLLECTION_RECORDED','EXCHANGE_CREDIT_APPLIED',
  'CASH_REFUND_RECORDED','MANUAL_NONCASH_REFUND_RECORDED','EXCHANGE_CREDIT_RELEASED',
  'DRAWER_COLLECTION','DRAWER_REFUND_DISBURSED'
] as const;
export const SUPPLIER_CASH_EVENT_KINDS=['SUPPLIER_CASH_PAID','SUPPLIER_CASH_RECEIVED'] as const;
type EventKind=typeof FINANCE_EVENT_KINDS[number]|typeof SUPPLIER_CASH_EVENT_KINDS[number];
export type FinancePeriod={from:string;to:string};
type Bucket={count:string;minor:string};
type EventRow={kind:EventKind;branchCount:string;branchMinor:string;attributedCount:string;
  attributedMinor:string;unknownCount:string;unknownMinor:string;shopCount:string;shopMinor:string};

export function validateFinancePeriod(from:string,to:string):FinancePeriod{
  const parse=(s:string)=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2000-01-01'||s>'9999-12-31')
      return g16Fail('G16_FIN_INVALID_DATE_RANGE',422);
    const d=new Date(s+'T00:00:00Z');
    if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)
      return g16Fail('G16_FIN_INVALID_DATE_RANGE',422);
    return d.getTime();
  };
  const start=parse(from),end=parse(to);
  if(end<start||end-start>365*86400000)return g16Fail('G16_FIN_INVALID_DATE_RANGE',422);
  return {from,to};
}
const exact=(v:string)=>{
  if(typeof v!=='string'||!/^(0|[1-9]\d*)$/.test(v))return g16Fail('G16_FIN_PERIOD_INVALID_TOTAL');
  return BigInt(v);
};
export function reconcileFinancePeriodRows(rows:readonly EventRow[],includeSupplier=false){
  const kinds:readonly EventKind[]=includeSupplier?[...FINANCE_EVENT_KINDS,...SUPPLIER_CASH_EVENT_KINDS]:FINANCE_EVENT_KINDS;
  if(rows.length!==kinds.length)return g16Fail('G16_FIN_PERIOD_INCOMPLETE');
  const seen=new Set<EventKind>();
  return rows.map(r=>{
    if(!kinds.includes(r.kind)||seen.has(r.kind))
      return g16Fail('G16_FIN_PERIOD_INCOMPLETE');
    seen.add(r.kind);
    const branch:Bucket={count:r.branchCount,minor:r.branchMinor};
    const attributed:Bucket={count:r.attributedCount,minor:r.attributedMinor};
    const unattributed:Bucket={count:r.unknownCount,minor:r.unknownMinor};
    const shop:Bucket={count:r.shopCount,minor:r.shopMinor};
    for(const key of ['count','minor'] as const){
      if(exact(branch[key])>exact(attributed[key])||
         exact(attributed[key])+exact(unattributed[key])!==exact(shop[key]))
        return g16Fail('G16_FIN_PERIOD_RECONCILIATION_FAILED');
    }
    return {kind:r.kind,branch,attributed,unattributed,shop};
  });
}

/** Event-date reconciliation, not an as-of due report or net profit.
 * Issue and return credit are assigned to the original issue branch.
 * Void, collection, refund origination and drawer events retain their actual
 * own branch. Historical NULL branches stay in an explicit shop-only bucket.
 * Original issue amounts include later voids; void amounts are separate events.
 * Same date basis as original report export for recorded collections/refunds.
 */
export async function g16FinancePeriodTx(tx:G16Tx,p:G16Principal,branchId:string,period:FinancePeriod){
  if(p.actor.role!=='OWNER')return g16Fail('G16_FIN_OWNER_ONLY',403);
  const {from,to}=validateFinancePeriod(period.from,period.to);
  await g16PrincipalTx(tx,p,true);
  await g16BranchTx(tx,p,branchId,'VIEW');
  const supplierCashEvidenceAvailable=(await tx.query<{ready:boolean}>(
    "SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS ready")).rows[0]?.ready===true;
  const supplierSql=supplierCashEvidenceAvailable?`
      UNION ALL
      SELECT CASE WHEN d.supplier_payment_id IS NOT NULL THEN 'SUPPLIER_CASH_PAID' ELSE 'SUPPLIER_CASH_RECEIVED' END,
        d.branch_id,d.amount_minor::numeric
      FROM cash_drawer_events d CROSS JOIN bounds b WHERE d.shop_id=$1
       AND (d.supplier_payment_id IS NOT NULL OR d.supplier_refund_receipt_id IS NOT NULL)
       AND d.recorded_at>=b.lo_time AND d.recorded_at<b.hi_time`:'';
  const kinds=supplierCashEvidenceAvailable?[...FINANCE_EVENT_KINDS,...SUPPLIER_CASH_EVENT_KINDS]:[...FINANCE_EVENT_KINDS];
  const {rows}=await tx.query<EventRow>(`
    WITH bounds AS (
      SELECT $3::date AS lo,$4::date AS hi,
        $3::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS lo_time,
        ($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka' AS hi_time
    ), events AS (
      SELECT 'INVOICE_ISSUED'::text AS kind,i.issue_branch_id AS branch,i.total_minor::numeric AS minor
      FROM invoices i CROSS JOIN bounds b WHERE i.shop_id=$1 AND i.created_at>=b.lo_time AND i.created_at<b.hi_time
      UNION ALL
      SELECT 'INVOICE_VOIDED',i.void_branch_id,i.total_minor::numeric
      FROM invoices i CROSS JOIN bounds b WHERE i.shop_id=$1 AND i.status='VOIDED'
        AND i.voided_at>=b.lo_time AND i.voided_at<b.hi_time
      UNION ALL
      SELECT 'RETURN_CREDIT',i.issue_branch_id,r.credit_minor::numeric
      FROM invoice_order_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      CROSS JOIN bounds b WHERE r.shop_id=$1 AND r.recorded_at>=b.lo_time AND r.recorded_at<b.hi_time
      UNION ALL
      SELECT 'RETURN_CREDIT',i.issue_branch_id,r.credit_minor::numeric
      FROM invoice_order_partial_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      CROSS JOIN bounds b WHERE r.shop_id=$1 AND r.recorded_at>=b.lo_time AND r.recorded_at<b.hi_time
      UNION ALL
      SELECT CASE p.method WHEN 'EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_APPLIED'
        WHEN 'CASH' THEN 'CASH_COLLECTION_RECORDED' ELSE 'MANUAL_NONCASH_COLLECTION_RECORDED' END,
        p.collected_branch_id,p.amount_minor::numeric
      FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      CROSS JOIN bounds b WHERE p.shop_id=$1
        AND COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) BETWEEN b.lo AND b.hi
      UNION ALL
      SELECT CASE r.method WHEN 'EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_RELEASED'
        WHEN 'CASH' THEN 'CASH_REFUND_RECORDED' ELSE 'MANUAL_NONCASH_REFUND_RECORDED' END,
        r.refund_branch_id,r.amount_minor::numeric
      FROM refund_records r CROSS JOIN bounds b WHERE r.shop_id=$1
        AND r.recorded_at>=b.lo_time AND r.recorded_at<b.hi_time
      UNION ALL
      SELECT 'DRAWER_COLLECTION',d.branch_id,d.amount_minor::numeric
      FROM cash_drawer_events d CROSS JOIN bounds b WHERE d.shop_id=$1
        AND d.event_kind IN('CASH_SALE','CASH_COLLECTION') AND d.recorded_at>=b.lo_time AND d.recorded_at<b.hi_time
      UNION ALL
      SELECT 'DRAWER_REFUND_DISBURSED',d.branch_id,p.amount_minor::numeric
      FROM cash_refund_payouts p JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
        AND d.shift_id=p.shift_id AND d.event_kind='CASH_REFUND' AND d.amount_minor=p.amount_minor
      CROSS JOIN bounds b WHERE p.shop_id=$1 AND p.physically_disbursed_at>=b.lo_time AND p.physically_disbursed_at<b.hi_time
      ${supplierSql}
    )
    SELECT k.kind,
      COUNT(e.kind) FILTER(WHERE e.branch=$2)::text AS "branchCount",
      COALESCE(SUM(e.minor) FILTER(WHERE e.branch=$2),0)::text AS "branchMinor",
      COUNT(e.kind) FILTER(WHERE e.branch IS NOT NULL)::text AS "attributedCount",
      COALESCE(SUM(e.minor) FILTER(WHERE e.branch IS NOT NULL),0)::text AS "attributedMinor",
      COUNT(e.kind) FILTER(WHERE e.branch IS NULL)::text AS "unknownCount",
      COALESCE(SUM(e.minor) FILTER(WHERE e.branch IS NULL),0)::text AS "unknownMinor",
      COUNT(e.kind)::text AS "shopCount",COALESCE(SUM(e.minor),0)::text AS "shopMinor"
    FROM unnest($5::text[]) WITH ORDINALITY k(kind,ord)
    LEFT JOIN events e ON e.kind=k.kind GROUP BY k.kind,k.ord ORDER BY k.ord
  `,[p.actor.shopId,branchId,from,to,kinds]);
  return {branchId,from,to,timeZone:'Asia/Dhaka' as const,
    basis:'ORIGINAL_EVENT_DATES' as const,bankSettlementVerified:false as const,
    includesHistoricalDue:false as const,includesCogs:false as const,
    supplierCashEvidenceAvailable,events:reconcileFinancePeriodRows(rows,supplierCashEvidenceAvailable)};
}
