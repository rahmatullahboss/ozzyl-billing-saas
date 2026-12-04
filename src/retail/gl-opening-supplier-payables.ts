import type {PoolClient} from 'pg';
import {validateFinancePeriod} from '../branch/g16-finance-period.js';

/** Reconstruct ONLY recorded supplier AP; never include draft POs, refund
 * receivables or external/legacy supplier obligations. The caller supplies an
 * authorized shop-scoped REPEATABLE READ transaction. */
export async function loadOpeningSupplierPayables(tx:PoolClient,shopId:string,openingDate:string){
  validateFinancePeriod(openingDate,openingDate);
  const result=await tx.query<{cutoffAt:Date;complete:boolean;knownMinor:string;knownCount:string;unknownCount:string}>(`
    WITH bound AS (
      SELECT $2::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS at
    ), original AS (
      -- Include receipts with no corresponding payable, not merely the AP rows.
      SELECT r.id AS receipt_id,p.id AS payable_id,r.created_at AS receipt_at,
        p.created_at AS payable_at,r.total_minor,p.original_amount_minor,
        COALESCE(l.n,0) AS lines,COALESCE(l.total,0) AS line_total,b.at
      FROM purchase_receipts r CROSS JOIN bound b
      LEFT JOIN purchase_payables p ON p.shop_id=r.shop_id AND p.receipt_id=r.id AND p.order_id=r.order_id
      LEFT JOIN LATERAL (
        SELECT count(*) n,sum(received_cost_minor::numeric) total
        FROM purchase_receipt_lines WHERE shop_id=r.shop_id AND receipt_id=r.id AND order_id=r.order_id
      ) l ON true
      WHERE r.shop_id=$1 AND (r.created_at<b.at OR p.created_at<b.at)
    ), evidence AS (
      SELECT o.*,COALESCE(pay.paid,0) paid,COALESCE(ret.ap_offset,0) offset_minor,
        COALESCE(pay.bad,0)+COALESCE(ret.bad,0) bad
      FROM original o
      LEFT JOIN LATERAL (
        SELECT sum(amount_minor::numeric) FILTER(WHERE recorded_at<o.at) paid,
          count(*) FILTER(WHERE recorded_at IS NULL OR
            (recorded_at<o.at AND (recorded_at<o.payable_at OR amount_minor IS NULL OR amount_minor<=0))) bad
        FROM purchase_supplier_payments WHERE shop_id=$1 AND payable_id=o.payable_id
      ) pay ON true
      LEFT JOIN LATERAL (
        SELECT sum(a.ap_offset_minor::numeric) FILTER(WHERE r.recorded_at<o.at AND a.created_at<o.at) ap_offset,
          count(*) FILTER(WHERE (r.recorded_at IS NULL OR r.recorded_at<o.at OR a.created_at<o.at)
            AND (r.recorded_at IS NULL OR r.recorded_at<o.payable_at OR a.id IS NULL
              OR a.created_at IS NULL OR a.created_at<r.recorded_at OR
              (r.recorded_at<o.at) IS DISTINCT FROM (a.created_at<o.at)
              OR r.credit_minor IS NULL OR a.ap_offset_minor IS NULL OR a.receivable_minor IS NULL
              OR a.ap_offset_minor<0 OR a.receivable_minor<0
              OR r.credit_minor::numeric<>a.ap_offset_minor::numeric+a.receivable_minor::numeric)) bad
        FROM purchase_supplier_returns r
        LEFT JOIN purchase_supplier_return_allocations a
          ON a.shop_id=r.shop_id AND a.payable_id=r.payable_id AND a.return_id=r.id
        WHERE r.shop_id=$1 AND r.payable_id=o.payable_id
      ) ret ON true
    ), classified AS (
      SELECT original_amount_minor::numeric-paid-offset_minor AS due,
        (payable_id IS NULL OR receipt_at IS NULL OR payable_at IS NULL OR receipt_at>=at OR payable_at>=at
          OR payable_at<receipt_at OR original_amount_minor IS NULL OR total_minor IS NULL
          OR original_amount_minor<0 OR original_amount_minor<>total_minor
          OR lines=0 OR line_total<>total_minor OR bad<>0
          OR original_amount_minor::numeric-paid-offset_minor<0) AS unknown
      FROM evidence
    )
    SELECT b.at AS "cutoffAt",b.at<=transaction_timestamp() AS complete,
      COALESCE((SELECT sum(due) FROM classified WHERE unknown IS FALSE),0)::text AS "knownMinor",
      (SELECT count(*) FROM classified WHERE unknown IS FALSE)::text AS "knownCount",
      (SELECT count(*) FROM classified WHERE unknown IS NOT FALSE)::text AS "unknownCount"
    FROM bound b
  `,[shopId,openingDate]);
  const row=result.rows[0];
  if(!row||![row.knownMinor,row.knownCount,row.unknownCount].every(v=>typeof v==='string'&&/^(0|[1-9][0-9]*)$/.test(v)))
    throw Error('GL_OPENING_AP_SOURCE_INCONSISTENT');
  return {basis:'RECORDED_RECEIPTS_LESS_PAYMENTS_AND_AP_OFFSETS' as const,
    cutoffAt:row.cutoffAt.toISOString(),complete:row.complete,
    exactMinor:row.complete&&row.unknownCount==='0'?row.knownMinor:null,
    knownCount:row.knownCount,unknownCount:row.unknownCount};
}
