/** REST-09K — Owner-only, non-mutating Restaurant refund source reconciliation.
 * A refund must never infer a physical raw-stock return from cooked KOTs.
 * No amount here authorizes refund, clearing, journal reversal or bank payout.
 * An approved financial writer must recheck every source under invoice lock.
 */
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';

type InvoiceRow={
 ticket_id:string;invoice_id:string;invoice_status:string;ticket_status:string;
 total_minor:string;paid_minor:string;tracked_order:boolean;
};
type MoneyRow={
 payment_minor:string;payment_count:string;corrected_payment_count:string;
 unverified_payment_origin_count:string;
 refund_minor:string;refund_count:string;return_count:string;partial_return_count:string;
};
type PreparedRow={
 batch_count:string;gl_link_count:string;classified_count:string;sold_count:string;
 mismatch_count:string;prepared_cost_minor:string;gl_cost_minor:string;
};
const integer=(value:unknown):bigint|null=>{
 if(typeof value!=='string'||!/^(?:0|[1-9][0-9]{0,15})$/.test(value))return null;
 const result=BigInt(value);return result<=9007199254740991n?result:null;
};
const count=(value:unknown):number|null=>{
 const n=integer(value);
 return n!==null&&n<=100000n?Number(n):null;
};
export type RestaurantRefundSourceRow={
 invoice:InvoiceRow;money:MoneyRow;prepared:PreparedRow;
};
export function assessRestaurantRefundSource(source:RestaurantRefundSourceRow){
 const {invoice:i,money:m,prepared:p}=source;
 const blockers:string[]=[];
 const total=integer(i.total_minor),paid=integer(i.paid_minor);
 const collected=integer(m.payment_minor),alreadyRefunded=integer(m.refund_minor);
 const batches=count(p.batch_count),gl=count(p.gl_link_count);
 const classified=count(p.classified_count),sold=count(p.sold_count);
 const mismatch=count(p.mismatch_count);
 const cost=integer(p.prepared_cost_minor),journaled=integer(p.gl_cost_minor);
 const paymentCount=count(m.payment_count),corrected=count(m.corrected_payment_count);
 const sourceMismatch=count(m.unverified_payment_origin_count);
 const refunds=count(m.refund_count),returns=count(m.return_count);
 const partial=count(m.partial_return_count);
 if(i.invoice_status!=='POSTED'||i.ticket_status!=='BILLED')
  blockers.push('ORIGINAL_RESTAURANT_INVOICE_NOT_POSTED');
 if(i.tracked_order!==false)blockers.push('TRACKED_CREDIT_OR_DELIVERY_UNSUPPORTED');
 if(total===null||total<=0n||paid!==total||collected!==total||paymentCount===null||paymentCount<1||paymentCount>100)
  blockers.push('ORIGINAL_PAYMENT_COVERAGE_UNVERIFIED');
 if(sourceMismatch===null||sourceMismatch!==0)
  blockers.push('ORIGINAL_PAYMENT_CUSTODY_UNVERIFIED');
 if(corrected===null||corrected!==0)blockers.push('PAYMENT_CORRECTION_REQUIRES_SPECIALIST');
 if(refunds===null||alreadyRefunded===null||alreadyRefunded>0n||refunds>0||
    returns===null||returns>0||partial===null||partial>0)
  blockers.push('RETURN_OR_REFUND_ALREADY_EXISTS');
 if(batches===null||batches<1||batches>200||gl!==batches||
    classified!==batches||sold!==batches||mismatch!==0||cost===null||
    journaled===null||cost!==journaled)
  blockers.push('PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE');
 // Existing Retail/G16 refund physically expects SALE->RETURN pairs.
 // Always block its use for prepared food regardless of apparent source parity.
 blockers.push('CERTIFIED_NONRESTOCK_CASH_AND_GL_REFUND_WRITER_MISSING');
 return {
  invoiceId:i.invoice_id,ticketId:i.ticket_id,
  invoiceStatus:i.invoice_status,ticketStatus:i.ticket_status,
  originalTotalMinor:i.total_minor,recordedPaidMinor:m.payment_minor,
  preparedCostMinor:p.prepared_cost_minor,
  costGlLinkMinor:p.gl_cost_minor,
  preparedBatchCount:p.batch_count,
  sourceReadyForManualReview:blockers.length===1,
  canRecordRefund:false as const,canUseRetailRefund:false as const,
  canRestoreRawIngredients:false as const,
  paymentSentOrBankSettled:false as const,
  previewOnly:true as const,blockers
 };
}
/** Repeatable-read snapshot: accurate for review only, not a reservation. */
export async function readRestaurantRefundSource(shopId:string,ticketId:string){
 return scopedTx(shopId,async tx=>{
  const linked=await tx.query<InvoiceRow>(`
   SELECT l.ticket_id,l.invoice_id,i.status AS invoice_status,
     t.status AS ticket_status,
     i.total_minor::text,i.paid_minor::text,i.tracked_order
   FROM restaurant_ticket_bill_links l
   JOIN restaurant_tickets t ON t.shop_id=l.shop_id AND t.id=l.ticket_id
   JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
   WHERE l.shop_id=$1 AND l.ticket_id=$2`,[shopId,ticketId]);
  const invoice=linked.rows[0];
  if(!invoice)
   throw new RestaurantTicketError(404,'RESTAURANT_REFUND_INVOICE_NOT_LINKED',
    'এই Ticket-এর মূল Restaurant invoice পাওয়া যায়নি');
  const money=await tx.query<MoneyRow>(`
    SELECT
    (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
      WHERE shop_id=$1 AND invoice_id=$2) AS payment_minor,
    (SELECT COUNT(*)::text FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2)
      AS payment_count,
    (SELECT COUNT(*)::text FROM invoice_payments
      WHERE shop_id=$1 AND invoice_id=$2
        AND (g16_correction_source_payment_id IS NOT NULL
          OR g16_correction_paired_payment_id IS NOT NULL))
      AS corrected_payment_count,
    (SELECT COUNT(*)::text FROM invoice_payments p
       JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
       WHERE p.shop_id=$1 AND p.invoice_id=$2 AND
        (p.collected_branch_id=i.issue_branch_id AND
         p.received_by=i.cashier_user_id AND
         p.received_at IS NOT NULL AND p.received_at>=i.created_at AND
         p.received_at<=clock_timestamp() AND
         p.received_on=(p.received_at AT TIME ZONE 'Asia/Dhaka')::date
         AND p.method IN ('CASH','MANUAL_BANK','MANUAL_MOBILE')) IS NOT TRUE)
      AS unverified_payment_origin_count,
    (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
      WHERE shop_id=$1 AND invoice_id=$2) AS refund_minor,
    (SELECT COUNT(*)::text FROM refund_records
      WHERE shop_id=$1 AND invoice_id=$2) AS refund_count,
    (SELECT COUNT(*)::text FROM invoice_order_returns
      WHERE shop_id=$1 AND invoice_id=$2) AS return_count,
    (SELECT COUNT(*)::text FROM invoice_order_partial_returns
      WHERE shop_id=$1 AND invoice_id=$2) AS partial_return_count`,
    [shopId,invoice.invoice_id]);
  const prepared=await tx.query<PreparedRow>(`
    WITH b AS (
      SELECT id FROM restaurant_preparation_batches
       WHERE shop_id=$1 AND ticket_id=$2
    ), summaries AS (
      SELECT b.id,
        (SELECT COALESCE(SUM(i.verified_cost_minor),0)::text
         FROM restaurant_preparation_ingredients i
         WHERE i.shop_id=$1 AND i.batch_id=b.id) AS cost,
        (SELECT l.amount_minor::text FROM restaurant_preparation_journal_links l
         WHERE l.shop_id=$1 AND l.batch_id=b.id) AS journal_cost,
        (SELECT COUNT(*)::text FROM restaurant_preparation_dispositions d
         WHERE d.shop_id=$1 AND d.batch_id=b.id
          AND d.disposition='FOOD_SOLD' AND d.related_invoice_id=$3) AS sold
      FROM b
    )
    SELECT COUNT(*)::text AS batch_count,
      COUNT(j.batch_id)::text AS gl_link_count,
      COUNT(d.batch_id)::text AS classified_count,
      COUNT(*) FILTER(WHERE s.sold='1')::text AS sold_count,
      COUNT(*) FILTER(WHERE s.journal_cost IS NULL OR
        s.cost<>s.journal_cost OR s.sold<>'1')::text AS mismatch_count,
      COALESCE(SUM(s.cost::numeric),0)::text AS prepared_cost_minor,
      COALESCE(SUM(COALESCE(s.journal_cost,'0')::numeric),0)::text AS gl_cost_minor
    FROM summaries s
    LEFT JOIN restaurant_preparation_journal_links j
      ON j.shop_id=$1 AND j.batch_id=s.id
    LEFT JOIN restaurant_preparation_dispositions d
      ON d.shop_id=$1 AND d.batch_id=s.id`,
    [shopId,ticketId,invoice.invoice_id]);
  if(!money.rows[0]||!prepared.rows[0])
   throw new RestaurantTicketError(409,'RESTAURANT_REFUND_SOURCE_UNAVAILABLE',
    'Refund source reconciliation সম্পূর্ণ হয়নি');
  return assessRestaurantRefundSource({invoice,money:money.rows[0],prepared:prepared.rows[0]});
 },{isolation:'REPEATABLE READ',readOnly:true});
}
