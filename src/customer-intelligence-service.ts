import {scopedTx} from './db.js';
import {nonnegativeMinor} from './customer-intelligence-metrics.js';
import type {CustomerIntelligenceQuery,CustomerIntelligenceResponse,CustomerIntelligenceRow} from '../shared/customer-intelligence-contract.js';

export class CustomerIntelligenceError extends Error{
  constructor(readonly statusCode:number,readonly code:string,message:string){super(message);}
}

/**
 * The cohort ALWAYS uses lifetime POSTED invoices. 30/60/90 days limit the
 * separate window metrics by original Asia/Dhaka sale date; a return posted
 * later adjusts the original invoice's billed value as of this snapshot.
 *
 * CTEs aggregate return sources independently of invoice joins, so a sale is
 * never duplicated by multiple partial return/refund records.
 */
export const CUSTOMER_INTELLIGENCE_SQL=`
WITH credits AS (
  SELECT shop_id,invoice_id,SUM(credit_minor::numeric) AS credit_minor
  FROM (
    SELECT shop_id,invoice_id,credit_minor FROM invoice_order_returns WHERE shop_id=$1
    UNION ALL
    SELECT shop_id,invoice_id,credit_minor FROM invoice_order_partial_returns WHERE shop_id=$1
  ) event_credit
  GROUP BY shop_id,invoice_id
),
posted AS (
  SELECT i.shop_id,i.id,i.customer_id,i.created_at,i.total_minor::numeric AS original_minor,
    COALESCE(cr.credit_minor,0::numeric) AS credit_minor,
    CASE WHEN COALESCE(cr.credit_minor,0::numeric)>i.total_minor::numeric
      THEN NULL::numeric
      ELSE i.total_minor::numeric-COALESCE(cr.credit_minor,0::numeric) END AS adjusted_minor
  FROM invoices i
  LEFT JOIN credits cr ON cr.shop_id=i.shop_id AND cr.invoice_id=i.id
  WHERE i.shop_id=$1 AND i.status='POSTED'
),
metrics AS (
  SELECT c.id,c.name,c.active,
    COUNT(p.id)::bigint AS invoice_count,
    MIN(p.created_at) AS first_purchase_at,MAX(p.created_at) AS last_purchase_at,
    COALESCE(SUM(p.adjusted_minor),0::numeric) AS adjusted_minor,
    COUNT(p.id) FILTER (WHERE $2::integer IS NULL OR
      p.created_at >= (((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
        - ($2::integer-1))::timestamp AT TIME ZONE 'Asia/Dhaka'))::bigint AS window_invoice_count,
    COALESCE(SUM(p.adjusted_minor) FILTER (WHERE $2::integer IS NULL OR
      p.created_at >= (((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
        - ($2::integer-1))::timestamp AT TIME ZONE 'Asia/Dhaka')),0::numeric) AS window_adjusted_minor
  FROM customers c
  LEFT JOIN posted p ON p.shop_id=c.shop_id AND p.customer_id=c.id
  WHERE c.shop_id=$1
  GROUP BY c.id,c.name,c.active
),
filtered AS (
  SELECT *,ROW_NUMBER() OVER(ORDER BY adjusted_minor DESC,id ASC)::text AS rank
  FROM metrics
  WHERE ($3::text='top' AND invoice_count>0)
     OR ($3::text='repeat' AND invoice_count>=2)
     OR ($3::text='oneTime' AND invoice_count=1)
     OR ($3::text='zeroPurchase' AND invoice_count=0)
),
paged AS (
  SELECT id,name,active,
    CASE WHEN invoice_count=0 THEN 'zeroPurchase'
         WHEN invoice_count=1 THEN 'oneTime' ELSE 'repeat' END AS segment,
    invoice_count::text AS qualified_invoice_count,
    first_purchase_at,last_purchase_at,
    adjusted_minor::text AS adjusted_billed_minor,
    (CASE WHEN invoice_count=0 THEN 0::numeric
          ELSE TRUNC(adjusted_minor/invoice_count) END)::text AS average_billed_minor,
    window_invoice_count::text AS window_invoice_count,
    window_adjusted_minor::text AS window_adjusted_billed_minor,rank
  FROM filtered ORDER BY adjusted_minor DESC,id ASC LIMIT $4 OFFSET $5
),
coverage AS (
  SELECT
    (SELECT COUNT(*)::text FROM invoices i
      WHERE i.shop_id=$1 AND i.customer_id IS NULL
        AND i.status IN ('POSTED','REFUNDED')) AS unlinked_invoices,
    (SELECT COUNT(*)::text FROM refund_records r
      LEFT JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      WHERE r.shop_id=$1 AND (i.id IS NULL OR i.customer_id IS NULL)) AS unlinked_refunds,
    (SELECT COUNT(*)::text FROM posted p
      WHERE p.adjusted_minor IS NULL OR p.credit_minor<0) AS invalid_posted_credits
)
SELECT (SELECT COUNT(*)::text FROM filtered) AS total,
  (SELECT COALESCE(jsonb_agg(to_jsonb(paged)
    ORDER BY adjusted_billed_minor::numeric DESC,id ASC),'[]'::jsonb) FROM paged) AS customers,
  coverage.unlinked_invoices,coverage.unlinked_refunds,coverage.invalid_posted_credits
FROM coverage
`;

type CustomerRow=Record<string,unknown>;
function readMinor(value:unknown):string{
  const result=String(value);
  nonnegativeMinor(result);
  return result;
}
function readDate(value:unknown):string|null{
  if(value===null||value===undefined)return null;
  const dt=new Date(String(value));
  if(!Number.isFinite(dt.getTime()))throw new CustomerIntelligenceError(409,'CUSTOMER_INTELLIGENCE_INTEGRITY','ক্রয়ের তারিখ যাচাই করা যায়নি');
  return dt.toISOString();
}
function mapRow(r:CustomerRow):CustomerIntelligenceRow{
  return {
    id:String(r.id),name:String(r.name),active:r.active===true,
    segment:r.segment as CustomerIntelligenceRow['segment'],
    qualifiedInvoiceCount:readMinor(r.qualified_invoice_count),
    firstPurchaseAt:readDate(r.first_purchase_at),lastPurchaseAt:readDate(r.last_purchase_at),
    adjustedBilledMinor:readMinor(r.adjusted_billed_minor),
    averageBilledMinor:readMinor(r.average_billed_minor),
    windowInvoiceCount:readMinor(r.window_invoice_count),
    windowAdjustedBilledMinor:readMinor(r.window_adjusted_billed_minor),
    rank:readMinor(r.rank)
  };
}

/** Owner membership is RECHECKED inside the same tenant-scoped read-only RR snapshot. */
export async function getCustomerIntelligence(shopId:string,userId:string,query:CustomerIntelligenceQuery):Promise<CustomerIntelligenceResponse>{
  return scopedTx(shopId,async tx=>{
    const membership=await tx.query<{role:string}>(`
      SELECT m.role FROM memberships m
      WHERE m.shop_id=$1 AND m.user_id=$2 AND m.active=true
        AND m.invite_revoked_at IS NULL LIMIT 1`,[shopId,userId]);
    if(membership.rows[0]?.role!=='OWNER')
      throw new CustomerIntelligenceError(403,'FORBIDDEN','শুধু দোকানের মালিক এই প্রতিবেদন দেখতে পারবেন');
    const offset=(query.page-1)*query.limit;
    const result=await tx.query(CUSTOMER_INTELLIGENCE_SQL,
      [shopId,query.windowDays,query.segment,query.limit,offset]);
    const raw=result.rows[0];
    if(!raw)throw new CustomerIntelligenceError(503,'REPORT_UNAVAILABLE','রিপোর্ট পাওয়া যায়নি');
    const invalid=readMinor(raw.invalid_posted_credits);
    // Corrupt or unverified return offsets must not yield misleading rankings.
    if(invalid!=='0')throw new CustomerIntelligenceError(409,'CUSTOMER_INTELLIGENCE_INTEGRITY',
      'কিছু রিটার্ন ক্রেডিট বিলের সঙ্গে মেলেনি; র‍্যাঙ্কিং প্রকাশ করা হয়নি');
    const unlinkedInvoices=readMinor(raw.unlinked_invoices);
    const unlinkedRefunds=readMinor(raw.unlinked_refunds);
    const complete=unlinkedInvoices==='0'&&unlinkedRefunds==='0';
    if(!Array.isArray(raw.customers))throw new CustomerIntelligenceError(503,'REPORT_UNAVAILABLE','রিপোর্ট পাওয়া যায়নি');
    return {
      segment:query.segment,windowDays:query.windowDays,
      segmentBasis:'ALL_TIME_POSTED_ONLY',windowBasis:'DHAKA_SALE_DATE_AS_OF_CURRENT_CREDIT',
      page:query.page,limit:query.limit,total:readMinor(raw.total),
      customers:raw.customers.map(mapRow),
      coverage:{
        unlinkedInvoiceCount:unlinkedInvoices,unlinkedRefundEventCount:unlinkedRefunds,
        invalidPostedCreditInvoiceCount:invalid,complete,
        note:complete?null:'পুরোনো customer_id ছাড়া বিল/রিফান্ড থাকায় সকল গ্রাহকের ক্রয়ের হিসাব সম্পূর্ণ নয়। নাম বা ফোন মিলিয়ে অনুমান করা হয়নি।'
      }
    };
  },{isolation:'REPEATABLE READ',readOnly:true});
}
