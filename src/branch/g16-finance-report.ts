import type {G16Principal,G16Tx} from './g16-common.js';
import {g16BranchTx,g16Fail,g16PrincipalTx} from './g16-common.js';

/**
 * G16-FIN read model from canonical invoice, payment, return and drawer rows.
 * No extra ledger. All amounts are exact decimal minor-unit strings.
 *
 * A branch's sales/due/revenue belong to the ORIGINAL issuing branch.
 * Collections/refunds/cash-shift movements belong to the actual EVENT branch,
 * including when their invoice was issued at another branch.
 *
 * Caller must use transaction-local app.shop_id and REPEATABLE READ. This
 * helper independently enforces current OWNER, session and branch access.
 */
export type G16FinanceTotals=Readonly<{
  issuedMinor:string;grossBeforeDiscountMinor:string;discountMinor:string;
  dueMinor:string;netSalesMinor:string;verifiedRevenueMinor:string|null;
  collectedMinor:string;refundedMinor:string;internalCreditAppliedMinor:string;
  internalCreditReleasedMinor:string;
  originalSaleRefundsMinor:string;originalSaleReturnCreditsMinor:string;
  cashDrawerCollectedMinor:string;shiftCount:string;
  cashCollectionRecordedMinor:string;manualNoncashCollectionRecordedMinor:string;
  manualNoncashRefundRecordedMinor:string;bankSettlementVerified:false;
  cashRefundRecordedMinor:string;cashRefundPayableMinor:string;
  cashRefundDisbursedMinor:string;
  issuedCount:string;voidedCount:string;voidsProcessedCount:string;
  financeVerification:'SOURCE_EVENT_PARITY'|'INCOMPLETE';
  verificationNote:string;
}>;

const nonnegative=(value:unknown):bigint=>{
  const text=String(value);
  if(!/^(0|[1-9]\d*)$/.test(text))
    g16Fail('G16_FIN_NEGATIVE_OR_NONINTEGER_TOTAL');
  return BigInt(text);
};
/** The recorded manual collection can be negative in a correction-only window. */
const signedRecorded=(value:unknown):bigint=>{
 const v=String(value);
 if(! /^-?(0|[1-9]\d*)$/.test(v)||v==='-0')g16Fail('G16_FIN_INVALID_RECORDED_TOTAL');
 return BigInt(v);
};
export function g16CheckFinanceTotals(row:Record<string,unknown>):G16FinanceTotals{
  const keys=['issuedMinor','grossBeforeDiscountMinor','discountMinor','dueMinor',
    'netSalesMinor','collectedMinor','refundedMinor',
    'cashCollectionRecordedMinor','manualNoncashCollectionRecordedMinor','manualNoncashRefundRecordedMinor',
    'internalCreditAppliedMinor','internalCreditReleasedMinor',
    'originalSaleRefundsMinor','originalSaleReturnCreditsMinor',
    'cashDrawerCollectedMinor','shiftCount','cashRefundRecordedMinor',
    'cashRefundPayableMinor','cashRefundDisbursedMinor','issuedCount','voidedCount',
    'voidsProcessedCount'] as const;
  const amounts=Object.fromEntries(keys.map(k=>[k,(k==='collectedMinor'||k==='manualNoncashCollectionRecordedMinor'?signedRecorded(row[k]):nonnegative(row[k])).toString()])) as
    Record<typeof keys[number],string>;
  const issues=nonnegative(row.invalidInvoiceCount);
  // Invoices already include discounts. Subtracting discount from issuedMinor
  // again would double-count discounts; partial-return CREDIT is revenue-out,
  // refund_records are money-out and must not be subtracted a second time.
  if(BigInt(amounts.grossBeforeDiscountMinor)!==
     BigInt(amounts.issuedMinor)+BigInt(amounts.discountMinor)||
     BigInt(amounts.netSalesMinor)>BigInt(amounts.issuedMinor)||
     (issues===0n && BigInt(amounts.netSalesMinor)+BigInt(amounts.originalSaleReturnCreditsMinor)!==BigInt(amounts.issuedMinor))||
     BigInt(amounts.cashRefundPayableMinor)>BigInt(amounts.cashRefundRecordedMinor)||
     BigInt(amounts.collectedMinor)!==BigInt(amounts.cashCollectionRecordedMinor)+
       BigInt(amounts.manualNoncashCollectionRecordedMinor)||
     BigInt(amounts.refundedMinor)!==BigInt(amounts.cashRefundRecordedMinor)+
       BigInt(amounts.manualNoncashRefundRecordedMinor))
    g16Fail('G16_FIN_REPORT_RECONCILIATION_FAILED');
  return {
    ...amounts,
    bankSettlementVerified:false,
    verifiedRevenueMinor:issues===0n?amounts.netSalesMinor:null,
    financeVerification:issues===0n?'SOURCE_EVENT_PARITY':'INCOMPLETE',
    verificationNote:issues===0n
      ?'Posted invoice and return/payment row parity only; not bank settlement, tax profit or cash drawer balance'
      :'Invoice payment/return source inconsistency: verified revenue withheld pending correction'
  };
}
export async function g16FinanceSummaryTx(
  tx:G16Tx,p:G16Principal,branchId:string
):Promise<G16FinanceTotals>{
  if(p.actor.role!=='OWNER')g16Fail('G16_FIN_OWNER_ONLY',403);
  await g16PrincipalTx(tx,p,true);
  await g16BranchTx(tx,p,branchId,'VIEW');
  const {rows}=await tx.query<Record<string,unknown>>(`
    WITH credits AS (
      SELECT shop_id,invoice_id,
        SUM(credit_minor::numeric) AS credit_minor,
        SUM(refund_minor::numeric) AS return_refund_minor
      FROM (
        SELECT shop_id,invoice_id,credit_minor,refund_minor
        FROM invoice_order_returns WHERE shop_id=$1
        UNION ALL
        SELECT shop_id,invoice_id,credit_minor,refund_minor
        FROM invoice_order_partial_returns WHERE shop_id=$1
      ) q GROUP BY shop_id,invoice_id
    ), per_invoice AS (
      SELECT i.id,i.status,i.tracked_order,i.total_minor::numeric AS billed,
        i.discount_minor::numeric AS discount,
        i.paid_minor::numeric AS paid,
        COALESCE(c.credit_minor,0)::numeric AS credit,
        COALESCE(c.return_refund_minor,0)::numeric AS return_refund,
        COALESCE((SELECT SUM(p.amount_minor::numeric)
          FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0) AS payment_sum,
        COALESCE((SELECT SUM(r.amount_minor::numeric)
          FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0) AS refund_sum,
        (SELECT COUNT(*) FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id
          AND r.partial_return_id IS NULL AND r.method<>'EXCHANGE_CREDIT' AND r.amount_minor=i.total_minor) AS full_immediate_refunds,
        -- A balanced tracked refund is unverified without its original
        -- payment allocation. Never guess the missing refund source.
        EXISTS(SELECT 1 FROM refund_records f WHERE f.shop_id=i.shop_id
          AND f.invoice_id=i.id AND i.tracked_order AND f.amount_minor<>(
            SELECT COALESCE(SUM(a.amount_minor),0) FROM g16_refund_payment_allocations a
            WHERE a.shop_id=f.shop_id AND a.refund_id=f.id)) AS refund_source_incomplete
      FROM invoices i
      LEFT JOIN credits c ON c.shop_id=i.shop_id AND c.invoice_id=i.id
      WHERE i.shop_id=$1 AND i.issue_branch_id=$2
    ), sales AS (
      SELECT
        COALESCE(SUM(billed) FILTER(WHERE status IN('POSTED','REFUNDED')),0) AS issued,
        COALESCE(SUM(discount) FILTER(WHERE status IN('POSTED','REFUNDED')),0) AS discount,
        COALESCE(SUM(billed-credit) FILTER(WHERE status='POSTED'),0) AS net_sales,
        COALESCE(SUM(billed-credit-paid+refund_sum) FILTER(WHERE status='POSTED'),0) AS due,
        COALESCE(SUM(CASE WHEN NOT tracked_order AND status='REFUNDED' AND
          credit=0 AND paid=billed AND refund_sum=billed AND full_immediate_refunds=1
          THEN billed ELSE credit END) FILTER(WHERE status IN('POSTED','REFUNDED')),0) AS credits,
        COUNT(*) FILTER(WHERE status IN('POSTED','REFUNDED')) AS issued_count,
        COUNT(*) FILTER(WHERE status='VOIDED') AS voided_count,
        COUNT(*) FILTER(
          WHERE payment_sum<>paid OR credit>billed OR refund_sum>paid
            OR (status='POSTED' AND (billed-credit-paid+refund_sum)<0)
            OR (status='POSTED' AND refund_sum<>return_refund)
            OR (status='REFUNDED' AND (refund_sum<>paid OR
                (tracked_order AND (credit<>billed OR return_refund<>refund_sum)) OR
                (NOT tracked_order AND (credit<>0 OR return_refund<>0 OR paid<>billed OR full_immediate_refunds<>1))))
            OR (status='VOIDED' AND (paid<>0 OR credit<>0 OR refund_sum<>0))
            OR credit<return_refund
            OR refund_source_incomplete
        ) AS invalid_count
      FROM per_invoice
    ), collection_events AS (
      SELECT
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method<>'EXCHANGE_CREDIT'),0) AS actual,
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method='CASH'),0) AS cash_recorded,
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method IN('MANUAL_BANK','MANUAL_MOBILE')),0) AS manual_noncash,
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method='EXCHANGE_CREDIT'),0) AS internal
      FROM invoice_payments
      WHERE shop_id=$1 AND collected_branch_id=$2
    ), refund_events AS (
      SELECT
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method<>'EXCHANGE_CREDIT'),0) AS actual,
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method IN('MANUAL_BANK','MANUAL_MOBILE')),0) AS manual_noncash,
        COALESCE(SUM(amount_minor::numeric) FILTER(WHERE method='EXCHANGE_CREDIT'),0) AS internal
      FROM refund_records
      WHERE shop_id=$1 AND refund_branch_id=$2
    ), refund_cash_obligations AS (
      SELECT COALESCE(SUM(r.amount_minor::numeric),0) AS recorded,
        COALESCE(SUM(r.amount_minor::numeric) FILTER(WHERE p.id IS NULL),0) AS payable
      FROM refund_records r LEFT JOIN cash_refund_payouts p
        ON p.shop_id=r.shop_id AND p.refund_record_id=r.id
      WHERE r.shop_id=$1 AND r.refund_branch_id=$2 AND r.method='CASH'
    ), refund_cash_disbursements AS (
      SELECT COALESCE(SUM(p.amount_minor::numeric),0) AS disbursed
      FROM cash_refund_payouts p JOIN cash_drawer_events d
        ON d.shop_id=p.shop_id AND d.id=p.id AND d.shift_id=p.shift_id
      WHERE p.shop_id=$1 AND d.branch_id=$2 AND d.event_kind='CASH_REFUND'
    ), original_sale_refunds AS (
      SELECT COALESCE(SUM(r.amount_minor::numeric)
        FILTER(WHERE r.method<>'EXCHANGE_CREDIT'),0) AS actual
      FROM refund_records r JOIN invoices i
        ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      WHERE r.shop_id=$1 AND i.issue_branch_id=$2
    ), void_events AS (
      SELECT COUNT(*) AS total FROM invoices
      WHERE shop_id=$1 AND void_branch_id=$2 AND status='VOIDED'
    ), drawer AS (
      SELECT COALESCE(SUM(CASE WHEN event_kind IN('CASH_SALE','CASH_COLLECTION') THEN amount_minor::numeric
          WHEN event_kind='CASH_RECORD_CORRECTION' THEN -amount_minor::numeric ELSE 0 END),0) AS actual
      FROM cash_drawer_events WHERE shop_id=$1 AND branch_id=$2
    ), shifts AS (
      SELECT COUNT(*) AS total FROM cash_shifts WHERE shop_id=$1 AND branch_id=$2
    )
    SELECT
      s.issued::text AS "issuedMinor",
      (s.issued+s.discount)::text AS "grossBeforeDiscountMinor",
      s.discount::text AS "discountMinor",
      s.due::text AS "dueMinor",
      s.net_sales::text AS "netSalesMinor",
      c.actual::text AS "collectedMinor",
      r.actual::text AS "refundedMinor",
      c.cash_recorded::text AS "cashCollectionRecordedMinor",
      c.manual_noncash::text AS "manualNoncashCollectionRecordedMinor",
      r.manual_noncash::text AS "manualNoncashRefundRecordedMinor",
      c.internal::text AS "internalCreditAppliedMinor",
      r.internal::text AS "internalCreditReleasedMinor",
      sr.actual::text AS "originalSaleRefundsMinor",
      s.credits::text AS "originalSaleReturnCreditsMinor",
      d.actual::text AS "cashDrawerCollectedMinor",
      sh.total::text AS "shiftCount",
      ro.recorded::text AS "cashRefundRecordedMinor",
      ro.payable::text AS "cashRefundPayableMinor",
      rd.disbursed::text AS "cashRefundDisbursedMinor",
      s.issued_count::text AS "issuedCount",
      s.voided_count::text AS "voidedCount",
      ve.total::text AS "voidsProcessedCount",
      s.invalid_count::text AS "invalidInvoiceCount"
    FROM sales s CROSS JOIN collection_events c CROSS JOIN refund_events r
      CROSS JOIN original_sale_refunds sr CROSS JOIN drawer d CROSS JOIN shifts sh
      CROSS JOIN void_events ve
      CROSS JOIN refund_cash_obligations ro CROSS JOIN refund_cash_disbursements rd
  `,[p.actor.shopId,branchId]);
  if(rows.length!==1)g16Fail('G16_FIN_REPORT_MISSING');
  return g16CheckFinanceTotals(rows[0]);
}
