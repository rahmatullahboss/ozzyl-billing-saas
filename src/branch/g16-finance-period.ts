import type {G16Principal,G16Tx} from './g16-common.js';
import {g16DisposalFinanceTx} from './g16-disposal-finance.js';
import {g16SupplierReturnFinanceTx} from './g16-supplier-return-finance.js';
import {g16TransitLossFinanceTx} from './g16-transit-loss-finance.js';
import {g16RecordedOperatingResultTx} from './g16-recorded-operating-result.js';
import {g16BranchTx,g16Fail,g16PrincipalTx} from './g16-common.js';

export const FINANCE_EVENT_KINDS=[
  'INVOICE_ISSUED','INVOICE_VOIDED','RETURN_CREDIT','CASH_COLLECTION_RECORDED',
  'MANUAL_NONCASH_COLLECTION_RECORDED','EXCHANGE_CREDIT_APPLIED',
  'CASH_REFUND_RECORDED','MANUAL_NONCASH_REFUND_RECORDED','EXCHANGE_CREDIT_RELEASED',
  'DRAWER_COLLECTION','DRAWER_REFUND_DISBURSED'
] as const;
export const SUPPLIER_CASH_EVENT_KINDS=['SUPPLIER_CASH_PAID','SUPPLIER_CASH_RECEIVED'] as const;
export const SUPPLIER_NONCASH_EVENT_KINDS=['SUPPLIER_BANK_PAID_RECORDED','SUPPLIER_MOBILE_PAID_RECORDED','SUPPLIER_BANK_REFUND_RECORDED','SUPPLIER_MOBILE_REFUND_RECORDED'] as const;
type EventKind=typeof FINANCE_EVENT_KINDS[number]|typeof SUPPLIER_CASH_EVENT_KINDS[number]|typeof SUPPLIER_NONCASH_EVENT_KINDS[number];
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
/** Signed recorded manual-payment corrections are legal; counts and due remain unsigned. */
const signed=(v:string)=>{
 if(typeof v!=='string'||! /^-?(0|[1-9]\d*)$/.test(v)||v==='-0')return g16Fail('G16_FIN_PERIOD_INVALID_TOTAL');
 return BigInt(v);
};
export function reconcileFinancePeriodRows(rows:readonly EventRow[],includeSupplier=false,includeSupplierNoncash=false){
  const kinds:readonly EventKind[]=[...FINANCE_EVENT_KINDS,...(includeSupplier?SUPPLIER_CASH_EVENT_KINDS:[]),...(includeSupplierNoncash?SUPPLIER_NONCASH_EVENT_KINDS:[])];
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
      if((key==='count'&&exact(branch[key])>exact(attributed[key]))||
          (key==='count'?exact(attributed[key])+exact(unattributed[key])!==exact(shop[key]):
           signed(attributed[key])+signed(unattributed[key])!==signed(shop[key])))
        return g16Fail('G16_FIN_PERIOD_RECONCILIATION_FAILED');
    }
    return {kind:r.kind,branch,attributed,unattributed,shop};
  });
}

/** Event-date reconciliation, with separately reconstructed recorded-time receivables.
 * Never infer the time of a historical NULL payment from the sale date. */
export async function g16HistoricalDueTx(tx:G16Tx,shopId:string,branchId:string|null,period:FinancePeriod){
  const {from,to}=validateFinancePeriod(period.from,period.to);
  // Use recorded timestamps, NOT operator-selected received_on dates, for the
  // state actually recorded by the cutoff. Both endpoints share one snapshot.
  const q=await tx.query<{cutoff:string;cutoffAt:Date;completeDay:boolean;scope:string;knownDueMinor:string;knownInvoices:string;unknownInvoices:string;unknownOriginalMinor:string}>(`
    WITH bounds AS (
      SELECT 'OPENING'::text AS cutoff,LEAST($3::date::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) AS at,
         ($3::date::timestamp AT TIME ZONE 'Asia/Dhaka')<=transaction_timestamp() AS complete
      UNION ALL SELECT 'CLOSING',LEAST(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()),
         (($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')<=transaction_timestamp()
    ), eligible AS (
      SELECT * FROM invoices WHERE shop_id=$1 AND created_at<LEAST(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp())
    ), pay AS (
      SELECT p.invoice_id,b.cutoff,
        SUM(p.amount_minor::numeric) AS total,
        COALESCE(SUM(p.amount_minor::numeric) FILTER(WHERE p.received_at<b.at),0) AS before,
        COUNT(*) FILTER(WHERE p.received_at IS NULL OR p.received_at<i.created_at) AS missing_time
      FROM invoice_payments p JOIN eligible i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      CROSS JOIN bounds b WHERE p.shop_id=$1 GROUP BY p.invoice_id,b.cutoff
    ), credits AS (
      SELECT r.invoice_id,b.cutoff,SUM(r.credit_minor::numeric) AS total_credit,
        SUM(r.refund_minor::numeric) AS total_refund,
        COALESCE(SUM(r.credit_minor::numeric) FILTER(WHERE r.recorded_at<b.at),0) AS before_credit,
        COALESCE(SUM(r.refund_minor::numeric) FILTER(WHERE r.recorded_at<b.at),0) AS before_refund,
        COUNT(*) FILTER(WHERE r.recorded_at<i.created_at) AS bad_time
      FROM (
        SELECT shop_id,invoice_id,credit_minor,refund_minor,recorded_at FROM invoice_order_returns WHERE shop_id=$1
        UNION ALL SELECT shop_id,invoice_id,credit_minor,refund_minor,recorded_at FROM invoice_order_partial_returns WHERE shop_id=$1
      ) r JOIN eligible i ON i.shop_id=r.shop_id AND i.id=r.invoice_id CROSS JOIN bounds b GROUP BY r.invoice_id,b.cutoff
    ), refunds AS (
      SELECT r.invoice_id,b.cutoff,SUM(r.amount_minor::numeric) AS total,
        COALESCE(SUM(r.amount_minor::numeric) FILTER(WHERE r.recorded_at<b.at),0) AS before,
        COUNT(*) FILTER(WHERE r.recorded_at<i.created_at) AS bad_time,
        COUNT(*) AS n,MIN(r.recorded_at) AS first_refund
      FROM refund_records r JOIN eligible i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      CROSS JOIN bounds b WHERE r.shop_id=$1 GROUP BY r.invoice_id,b.cutoff
    ), evidence AS (
      SELECT i.issue_branch_id AS branch,i.total_minor::numeric AS billed,b.cutoff,
       CASE WHEN i.status='VOIDED' AND i.voided_at<b.at THEN 0
         WHEN i.status='REFUNDED' AND NOT i.tracked_order AND r.first_refund<b.at THEN 0
         ELSE i.total_minor-COALESCE(c.before_credit,0)-COALESCE(p.before,0)+COALESCE(r.before,0) END AS due,
       COALESCE(p.missing_time,0)>0 OR COALESCE(c.bad_time,0)>0 OR COALESCE(r.bad_time,0)>0
       OR COALESCE(p.total,0)<>i.paid_minor OR COALESCE(r.total,0)>i.paid_minor
       OR COALESCE(c.total_credit,0)>i.total_minor OR COALESCE(c.total_refund,0)>COALESCE(c.total_credit,0)
       OR (i.status='VOIDED' AND (i.voided_at IS NULL OR i.voided_at<i.created_at OR COALESCE(c.total_credit,0)<>0 OR COALESCE(r.total,0)<>0 OR i.paid_minor<>0))
       OR (i.status='POSTED' AND (COALESCE(c.total_refund,0)<>COALESCE(r.total,0) OR i.total_minor-COALESCE(c.total_credit,0)-i.paid_minor+COALESCE(r.total,0)<0))
       OR (i.status='REFUNDED' AND (COALESCE(r.total,0)<>i.paid_minor OR
         (i.tracked_order AND (COALESCE(c.total_credit,0)<>i.total_minor OR COALESCE(c.total_refund,0)<>COALESCE(r.total,0)))
         OR (NOT i.tracked_order AND (COALESCE(r.n,0)<>1 OR COALESCE(c.total_credit,0)<>0))))
       OR COALESCE(c.before_refund,0)>COALESCE(r.before,0)
       OR COALESCE(r.before,0)>COALESCE(p.before,0)
       -- Exact historical due requires original payment-source attribution,
       -- not merely a balanced refund sum.
       OR (i.tracked_order AND EXISTS(
         SELECT 1 FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
         AND f.recorded_at<b.at
         AND f.amount_minor<>(SELECT COALESCE(SUM(a.amount_minor),0)
           FROM g16_refund_payment_allocations a
           WHERE a.shop_id=f.shop_id AND a.refund_id=f.id
             AND a.recorded_at<b.at)
       ))
       AS incomplete
      FROM eligible i CROSS JOIN bounds b LEFT JOIN pay p ON p.invoice_id=i.id AND p.cutoff=b.cutoff
       LEFT JOIN credits c ON c.invoice_id=i.id AND c.cutoff=b.cutoff LEFT JOIN refunds r ON r.invoice_id=i.id AND r.cutoff=b.cutoff
      WHERE i.created_at<b.at
    ), classified AS (
      SELECT *,incomplete OR due<0 OR due>billed AS unknown FROM evidence
    ), scopes AS (SELECT unnest(ARRAY['branch','attributed','unattributed','shop']) AS scope)
    SELECT b.cutoff,b.at AS "cutoffAt",b.complete AS "completeDay",s.scope,
       COALESCE(SUM(e.due) FILTER(WHERE NOT e.unknown),0)::text AS "knownDueMinor",
       COUNT(e.unknown) FILTER(WHERE NOT e.unknown)::text AS "knownInvoices",
       COUNT(e.unknown) FILTER(WHERE e.unknown)::text AS "unknownInvoices",
       COALESCE(SUM(e.billed) FILTER(WHERE e.unknown),0)::text AS "unknownOriginalMinor"
    FROM bounds b CROSS JOIN scopes s LEFT JOIN classified e ON e.cutoff=b.cutoff AND
       (s.scope='shop' OR (s.scope='branch' AND e.branch=$2) OR (s.scope='attributed' AND e.branch IS NOT NULL) OR (s.scope='unattributed' AND e.branch IS NULL))
    GROUP BY b.cutoff,b.at,b.complete,s.scope
  `,[shopId,branchId,from,to]);
  const snapshots=['OPENING','CLOSING'].map(cutoff=>{
    const rows=q.rows.filter(r=>r.cutoff===cutoff);
    if(rows.length!==4)g16Fail('G16_FIN_DUE_SNAPSHOT_INCOMPLETE');
    const get=(scope:string)=>{
      const r=rows.find(x=>x.scope===scope);
      if(!r)return g16Fail('G16_FIN_DUE_SNAPSHOT_INCOMPLETE');
      const {knownDueMinor,knownInvoices,unknownInvoices,unknownOriginalMinor}=r;
      for(const v of [knownDueMinor,knownInvoices,unknownInvoices,unknownOriginalMinor])exact(v);
      return {knownDueMinor,knownInvoices,unknownInvoices,unknownOriginalMinor,
        exactDueMinor:unknownInvoices==='0'?knownDueMinor:null};
    };
    const branch=get('branch'),attributed=get('attributed'),unattributed=get('unattributed'),shop=get('shop');
    for(const k of ['knownDueMinor','knownInvoices','unknownInvoices','unknownOriginalMinor'] as const)
      if(exact(branch[k])>exact(attributed[k])||exact(attributed[k])+exact(unattributed[k])!==exact(shop[k]))
        g16Fail('G16_FIN_DUE_SNAPSHOT_RECONCILIATION_FAILED');
    return {cutoff,cutoffAt:rows[0].cutoffAt.toISOString(),completeDay:rows[0].completeDay,branch,attributed,unattributed,shop};
  });
  return {basis:'RECORDED_TIME_BEFORE_LOCAL_MIDNIGHT_OR_CURRENT_SNAPSHOT' as const,opening:snapshots[0],closing:snapshots[1],
    unknownHistoryExcludedFromExactTotals:true as const};
}

/** Event-date reconciliation, not net profit.
 * Issue and return credit are assigned to the original issue branch.
 * Void, collection, refund origination and drawer events retain their actual
 * own branch. Historical NULL branches stay in an explicit shop-only bucket.
 * Original issue amounts include later voids; void amounts are separate events.
 * Same date basis as original report export for recorded collections/refunds.
 */
const METHODS=['CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT'] as const;
type MethodDetailRow={direction:'COLLECTION'|'REFUND';method:typeof METHODS[number];
  branchCount:string;branchMinor:string;attributedCount:string;attributedMinor:string;
  unknownCount:string;unknownMinor:string;shopCount:string;shopMinor:string};
/** Independent breakdown of the same original event rows, exact across all four scopes. */
export function reconcilePaymentMethods(rows:readonly MethodDetailRow[],events:ReturnType<typeof reconcileFinancePeriodRows>){
  const seen=new Set<string>();
  if(rows.length!==METHODS.length*2)g16Fail('G16_FIN_METHODS_INCOMPLETE');
  const details=rows.map(r=>{
    if(!['COLLECTION','REFUND'].includes(r.direction)||!METHODS.includes(r.method)||seen.has(r.direction+':'+r.method))
      return g16Fail('G16_FIN_METHODS_INCOMPLETE');
    seen.add(r.direction+':'+r.method);
    const branch={count:r.branchCount,minor:r.branchMinor},attributed={count:r.attributedCount,minor:r.attributedMinor},
      unattributed={count:r.unknownCount,minor:r.unknownMinor},shop={count:r.shopCount,minor:r.shopMinor};
    for(const key of ['count','minor'] as const)
      if((key==='count'&&exact(branch[key])>exact(attributed[key]))||
          (key==='count'?exact(attributed[key])+exact(unattributed[key])!==exact(shop[key]):
           signed(attributed[key])+signed(unattributed[key])!==signed(shop[key])))
        g16Fail('G16_FIN_METHODS_RECONCILIATION_FAILED');
    return {direction:r.direction,method:r.method,internal:r.method==='EXCHANGE_CREDIT',branch,attributed,unattributed,shop};
  });
  for(const direction of ['COLLECTION','REFUND'] as const){
    const groups=[
      {methods:['CASH'],kind:direction==='COLLECTION'?'CASH_COLLECTION_RECORDED':'CASH_REFUND_RECORDED'},
      {methods:['MANUAL_BANK','MANUAL_MOBILE'],kind:direction==='COLLECTION'?'MANUAL_NONCASH_COLLECTION_RECORDED':'MANUAL_NONCASH_REFUND_RECORDED'},
      {methods:['EXCHANGE_CREDIT'],kind:direction==='COLLECTION'?'EXCHANGE_CREDIT_APPLIED':'EXCHANGE_CREDIT_RELEASED'}
    ];
    for(const group of groups){
      const source=events.find(e=>e.kind===group.kind);
      if(!source)return g16Fail('G16_FIN_METHODS_INCOMPLETE');
      const matching=details.filter(d=>d.direction===direction&&group.methods.includes(d.method));
      for(const scope of ['branch','attributed','unattributed','shop'] as const)
        for(const key of ['count','minor'] as const)
          if(matching.reduce((n,d)=>n+(key==='count'?exact(d[scope][key]):signed(d[scope][key])),0n)!==(key==='count'?exact(source[scope][key]):signed(source[scope][key])))
            g16Fail('G16_FIN_METHODS_RECONCILIATION_FAILED');
    }
  }
  return details;
}
async function paymentMethodsTx(tx:G16Tx,shopId:string,branchId:string,from:string,to:string,events:ReturnType<typeof reconcileFinancePeriodRows>){
  const {rows}=await tx.query<MethodDetailRow>(`
    WITH source AS (
      SELECT 'COLLECTION'::text AS direction,p.method,p.collected_branch_id AS branch,p.amount_minor::numeric AS minor
      FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      WHERE p.shop_id=$1 AND COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) BETWEEN $3::date AND $4::date
      UNION ALL
      SELECT 'REFUND',r.method,r.refund_branch_id,r.amount_minor::numeric FROM refund_records r
      WHERE r.shop_id=$1 AND r.recorded_at>=($3::date::timestamp AT TIME ZONE 'Asia/Dhaka')
        AND r.recorded_at<(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')
    ), keys AS (
      SELECT d.direction,m.method FROM unnest(ARRAY['COLLECTION','REFUND']) WITH ORDINALITY d(direction,dord)
      CROSS JOIN unnest($5::text[]) WITH ORDINALITY m(method,mord)
    )
    SELECT k.direction,k.method,
      COUNT(s.direction) FILTER(WHERE s.branch=$2)::text AS "branchCount",
      COALESCE(SUM(s.minor) FILTER(WHERE s.branch=$2),0)::text AS "branchMinor",
      COUNT(s.direction) FILTER(WHERE s.branch IS NOT NULL)::text AS "attributedCount",
      COALESCE(SUM(s.minor) FILTER(WHERE s.branch IS NOT NULL),0)::text AS "attributedMinor",
      COUNT(s.direction) FILTER(WHERE s.branch IS NULL)::text AS "unknownCount",
      COALESCE(SUM(s.minor) FILTER(WHERE s.branch IS NULL),0)::text AS "unknownMinor",
      COUNT(s.direction)::text AS "shopCount",COALESCE(SUM(s.minor),0)::text AS "shopMinor"
    FROM keys k LEFT JOIN source s ON s.direction=k.direction AND s.method=k.method
    GROUP BY k.direction,k.method ORDER BY k.direction,k.method
  `,[shopId,branchId,from,to,METHODS]);
  return reconcilePaymentMethods(rows,events);
}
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
  const supplierNoncashBranchAvailable=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_supplier_noncash_branch_guard()') IS NOT NULL AS ready")).rows[0]?.ready===true;
  const noncashSupplierSql=supplierNoncashBranchAvailable?`
      UNION ALL
      SELECT CASE WHEN p.method='MANUAL_BANK' THEN 'SUPPLIER_BANK_PAID_RECORDED' ELSE 'SUPPLIER_MOBILE_PAID_RECORDED' END,
        p.settlement_branch_id,p.amount_minor::numeric
      FROM purchase_supplier_payments p CROSS JOIN bounds b WHERE p.shop_id=$1 AND p.method IN('MANUAL_BANK','MANUAL_MOBILE')
        AND p.recorded_at>=b.lo_time AND p.recorded_at<b.hi_time
      UNION ALL
      SELECT CASE WHEN r.method='MANUAL_BANK' THEN 'SUPPLIER_BANK_REFUND_RECORDED' ELSE 'SUPPLIER_MOBILE_REFUND_RECORDED' END,
        r.settlement_branch_id,r.amount_minor::numeric
      FROM purchase_supplier_refund_receipts r CROSS JOIN bounds b WHERE r.shop_id=$1 AND r.method IN('MANUAL_BANK','MANUAL_MOBILE')
        AND r.recorded_at>=b.lo_time AND r.recorded_at<b.hi_time`:'';
  const kinds=[...FINANCE_EVENT_KINDS,...(supplierCashEvidenceAvailable?SUPPLIER_CASH_EVENT_KINDS:[]),...(supplierNoncashBranchAvailable?SUPPLIER_NONCASH_EVENT_KINDS:[])];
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
      -- Ordinary immediate retail full refunds have no tracked return header.
      -- Reverse revenue at the original issue branch; the separate refund
      -- event still belongs to the branch that actually recorded the refund.
      SELECT 'RETURN_CREDIT',i.issue_branch_id,r.amount_minor::numeric
      FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      CROSS JOIN bounds b WHERE r.shop_id=$1 AND NOT i.tracked_order
        AND i.status='REFUNDED' AND r.partial_return_id IS NULL
        AND r.amount_minor=i.total_minor AND i.paid_minor=i.total_minor
        AND r.method<>'EXCHANGE_CREDIT'
        AND r.recorded_at>=b.lo_time AND r.recorded_at<b.hi_time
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
      SELECT 'DRAWER_COLLECTION',d.branch_id,
        CASE WHEN d.event_kind='CASH_RECORD_CORRECTION' THEN -d.amount_minor::numeric ELSE d.amount_minor::numeric END
      FROM cash_drawer_events d CROSS JOIN bounds b WHERE d.shop_id=$1
        AND d.event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_RECORD_CORRECTION') AND d.recorded_at>=b.lo_time AND d.recorded_at<b.hi_time
      UNION ALL
      SELECT 'DRAWER_REFUND_DISBURSED',d.branch_id,p.amount_minor::numeric
      FROM cash_refund_payouts p JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
        AND d.shift_id=p.shift_id AND d.event_kind='CASH_REFUND' AND d.amount_minor=p.amount_minor
      CROSS JOIN bounds b WHERE p.shop_id=$1 AND p.physically_disbursed_at>=b.lo_time AND p.physically_disbursed_at<b.hi_time
      ${supplierSql}
      ${noncashSupplierSql}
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
  const events=reconcileFinancePeriodRows(rows,supplierCashEvidenceAvailable,supplierNoncashBranchAvailable);
  const paymentMethods=await paymentMethodsTx(tx,p.actor.shopId,branchId,from,to,events);
  const inventoryDisposal=await g16DisposalFinanceTx(tx,p.actor.shopId,branchId,from,to);
  const supplierReturnCost=await g16SupplierReturnFinanceTx(tx,p.actor.shopId,branchId,from,to);
  const transitLoss=await g16TransitLossFinanceTx(tx,p.actor.shopId,branchId,from,to);
  const shopOperatingResult=await g16RecordedOperatingResultTx(tx,p.actor.shopId,from,to,events,inventoryDisposal?.shop??null,transitLoss.shop,supplierReturnCost.shop);
  return {branchId,from,to,timeZone:'Asia/Dhaka' as const,
    basis:'ORIGINAL_EVENT_DATES' as const,bankSettlementVerified:false as const,
    includesHistoricalDue:true as const,includesCogs:false as const,
    historicalDue:await g16HistoricalDueTx(tx,p.actor.shopId,branchId,{from,to}),
    supplierCashEvidenceAvailable,supplierNoncashBranchAvailable,events,paymentMethods,
    inventoryDisposal,supplierReturnCost,transitLoss,shopOperatingResult};
}
