/**
 * G16 ACTIVE warranty-exchange financial preview from the ORIGINAL invoice and
 * return ledgers. No money, payment, custody, plan or stock writes.
 *
 * Mirrors the original tracked partial-return algorithm exactly: allocate
 * discounted line totals in line_no/id order (last line receives remainder);
 * return unit credit telescopes over prior quantities. Cash entitlement is
 * NET PREVIOUSLY PAID in excess of the adjusted ORIGINAL receivable, never
 * the returned item's entire list value.
 *
 * This calculation is advisory and cannot authorize a G10/G16 writer; the
 * original PostgreSQL role gates and full transaction still own POST.
 */
import type {PoolClient} from 'pg';

export class G16ExchangeFinancePreviewError extends Error{
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new G16ExchangeFinancePreviewError(code);};
const max=BigInt(Number.MAX_SAFE_INTEGER);
const money=(v:string)=>{
  if(!/^(0|[1-9][0-9]*)$/.test(v)||BigInt(v)>max)deny('G16_EXCHANGE_FINANCE_AMOUNT_INVALID');
  return BigInt(v);
};
const pcs=(v:string,zeroAllowed=false)=>{
  if(!/^(0|[1-9][0-9]{0,8})(?:\.0{1,3})?$/.test(v))
    deny('G16_EXCHANGE_FINANCE_EXACT_PCS_REQUIRED');
  const q=BigInt(v.split('.')[0]);
  if(!zeroAllowed&&q===0n)deny('G16_EXCHANGE_FINANCE_EXACT_PCS_REQUIRED');
  return q;
};

export type G16ExchangeFinanceSnapshot={
  originalInvoiceId:string;
  originalLineId:string;
  originalTotalMinor:string;originalPaidMinor:string;originalDiscountMinor:string;
  lines:readonly {id:string;quantity:string;deliveredQuantity:string;totalMinor:string}[];
  priorReturnCreditMinor:string;priorRefundMinor:string;
  selectedPriorReturnedQuantity:string;selectedPriorReturnedCreditMinor:string;
  replacementPriceMinor:string;
  /** Immutable selected original sold-unit identity, never live catalog pricing. */
  selectedOriginalUnitCode:string;
  selectedOriginalBaseUnitsPerSellingUnit:string;
  /** An exact delivered + inspected one-serial return, never a replacement count. */
  returnedQuantity?:'1';
};
export function quoteG16ExactWarrantyFinances(input:G16ExchangeFinanceSnapshot){
  const total=money(input.originalTotalMinor),paid=money(input.originalPaidMinor);
  const discount=money(input.originalDiscountMinor);
  const oldCredit=money(input.priorReturnCreditMinor),oldRefund=money(input.priorRefundMinor);
  const replacement=money(input.replacementPriceMinor);
  if(!input.originalInvoiceId||!input.originalLineId||input.lines.length<1||
     input.lines.length>100||input.returnedQuantity&&input.returnedQuantity!=='1'||
     total===0n||paid>total||oldCredit>total||oldRefund>paid||
     oldRefund>oldCredit||
     replacement<=0n)deny('G16_EXCHANGE_FINANCE_ORIGINAL_UNSAFE');
  if(input.selectedOriginalUnitCode!=='PCS'||
     input.selectedOriginalBaseUnitsPerSellingUnit!=='1')
    deny('G16_EXCHANGE_FINANCE_EXACT_SERIAL_UNIT_REQUIRED');
  const gross=input.lines.reduce((n,l)=>n+money(l.totalMinor),0n);
  if(gross<=0n||gross-discount!==total||
     new Set(input.lines.map(l=>l.id)).size!==input.lines.length)
    deny('G16_EXCHANGE_FINANCE_SNAPSHOT_MISMATCH');
  let distributed=0n,selectedNet:bigint|null=null;
  for(let i=0;i<input.lines.length;i++){
    const line=input.lines[i];
    const lineGross=money(line.totalMinor);
    const net=i===input.lines.length-1?total-distributed:lineGross*total/gross;
    if(net<0n)deny('G16_EXCHANGE_FINANCE_DISCOUNT_INVALID');
    if(line.id===input.originalLineId)selectedNet=net;
    distributed+=net;
  }
  if(distributed!==total)deny('G16_EXCHANGE_FINANCE_ORIGINAL_LINE_MISSING');
  const selectedLineNet=selectedNet??deny('G16_EXCHANGE_FINANCE_ORIGINAL_LINE_MISSING');
  const selected=input.lines.find(l=>l.id===input.originalLineId)!;
  const qty=pcs(selected.quantity);
  const delivered=pcs(selected.deliveredQuantity);
  const priorQty=pcs(input.selectedPriorReturnedQuantity,true);
  const priorLineCredit=money(input.selectedPriorReturnedCreditMinor);
  if(delivered>qty||priorQty>=delivered||
      priorLineCredit!==selectedLineNet*priorQty/qty)
    deny('G16_EXCHANGE_FINANCE_ORIGINAL_DELIVERY_INVALID');
  const nextCredit=selectedLineNet*(priorQty+1n)/qty;
  const credit=nextCredit-priorLineCredit;
  if(credit<=0n||credit>total-oldCredit)
    deny('G16_EXCHANGE_FINANCE_RETURN_CREDIT_INVALID');
  const adjustedBefore=total-oldCredit,netPaidBefore=paid-oldRefund;
  if(netPaidBefore>adjustedBefore)
    deny('G16_EXCHANGE_FINANCE_PREVIOUS_LEDGER_INVALID');
  const adjustedAfter=adjustedBefore-credit;
  const paidBacked=netPaidBefore>adjustedAfter?netPaidBefore-adjustedAfter:0n;
  const oldDueBefore=adjustedBefore-netPaidBefore;
  const oldDueAfter=adjustedAfter>netPaidBefore?adjustedAfter-netPaidBefore:0n;
  const released=oldDueBefore-oldDueAfter;
  if(released+paidBacked!==credit||paidBacked>credit||paidBacked>netPaidBefore)
    deny('G16_EXCHANGE_FINANCE_CONSERVATION_INVALID');
  const applied=paidBacked<replacement?paidBacked:replacement;
  return Object.freeze({
    originalInvoiceId:input.originalInvoiceId,
    originalInvoiceLineId:input.originalLineId,
    returnedCreditMinor:credit.toString(),
    originalPriorRemainingDueMinor:oldDueBefore.toString(),
    originalDueReleasedMinor:released.toString(),
    originalRemainingDueAfterMinor:oldDueAfter.toString(),
    refundablePaidBackingMinor:paidBacked.toString(),
    internalCreditPossibleMinor:applied.toString(),
    replacementTotalMinor:replacement.toString(),
    newCollectionOrAgreementMinor:(replacement-applied).toString(),
    physicalRefundPossibleMinor:(paidBacked-applied).toString(),
    originalPlanRevisionRequired:oldDueAfter>0n,
    originalPriorReturnHistory:oldCredit>0n||oldRefund>0n||priorQty>0n,
    allocationRequiresCrossDomainAuthority:true as const,
    postingAllowed:false as const,
    advisoryOnly:true as const
  });
}

export async function readG16ExactWarrantyFinancesTx(
  tx:Pick<PoolClient,'query'>,shop:string,invoiceId:string,lineId:string,
  replacementProductId:string
){
  const invoice=await tx.query<{id:string;total_minor:string;paid_minor:string;discount_minor:string;status:string;tracked_order:boolean}>(`
    SELECT id,total_minor::text,paid_minor::text,discount_minor::text,status,tracked_order
    FROM invoices WHERE shop_id=$1 AND id=$2`,[shop,invoiceId]);
  const inv=invoice.rows[0];
  if(!inv||inv.status!=='POSTED'||!inv.tracked_order)
    deny('G16_EXCHANGE_FINANCE_ORIGINAL_UNSAFE');
  const lines=await tx.query<{id:string;quantity:string;delivered_quantity:string;total_minor:string;
    unit_code:string;selling_unit_id:string|null;selling_factor:string|null;
    selling_quantity:string|null;base_stock_units:string|null}>(`
    SELECT id,quantity::text,delivered_quantity::text,total_minor::text,
      unit_code,selling_unit_id,selling_factor::text,selling_quantity::text,
      base_stock_units::text
    FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2
    ORDER BY line_no,id`,[shop,invoiceId]);
  const actual=lines.rows.find(x=>x.id===lineId)??
    deny('G16_EXCHANGE_FINANCE_ORIGINAL_LINE_MISSING');
  // An exact warranty claim returns ONE physical serial unit, not a BOX,
  // CARTON or other selling unit containing many underlying serials.
  // Counting one boxed invoice quantity as one returned serial would credit
  // the entire discounted pack price and inflate refundable paid backing.
  // Preserve the immutable original selling snapshot; do not reconstruct
  // its factor from today's mutable catalog profile.
  const quantity=pcs(actual.quantity);
  const hasUnitSnapshot=actual.selling_unit_id!==null;
  if(actual.unit_code!=='PCS'||
    (hasUnitSnapshot&&
      (actual.selling_factor!=='1'||actual.selling_quantity!==actual.quantity||
       actual.base_stock_units!==quantity.toString()))||
    (!hasUnitSnapshot&&
      (actual.selling_factor!==null||actual.selling_quantity!==null||
       actual.base_stock_units!==null)))
    deny('G16_EXCHANGE_FINANCE_EXACT_SERIAL_UNIT_REQUIRED');
  const history=await tx.query<{previous_credit:string;previous_refund:string;paid_sum:string;
    returned_qty:string;returned_line_credit:string;all_return_line_credit:string;
    source_refund_sum:string;old_full:boolean;unpaired_refunds:boolean}>(`
    SELECT
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_credit,
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_refund,
      (SELECT COALESCE(SUM(refund_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS source_refund_sum,
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2) AS all_return_line_credit,
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
        WHERE shop_id=$1 AND invoice_id=$2) AS paid_sum,
      (SELECT COALESCE(SUM(quantity),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2 AND invoice_line_id=$3) AS returned_qty,
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2 AND invoice_line_id=$3) AS returned_line_credit,
      EXISTS(SELECT 1 FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) AS old_full,
      (
        EXISTS(SELECT 1 FROM invoice_order_partial_returns r
          WHERE r.shop_id=$1 AND r.invoice_id=$2
          AND r.refund_minor<>(SELECT COALESCE(SUM(f.amount_minor),0)
            FROM refund_records f WHERE f.shop_id=r.shop_id AND f.invoice_id=r.invoice_id
              AND f.partial_return_id=r.id))
        OR EXISTS(SELECT 1 FROM refund_records f
          WHERE f.shop_id=$1 AND f.invoice_id=$2
            AND (f.partial_return_id IS NULL OR NOT EXISTS(
              SELECT 1 FROM invoice_order_partial_returns r
              WHERE r.shop_id=f.shop_id AND r.invoice_id=f.invoice_id
                AND r.id=f.partial_return_id)))
      ) AS unpaired_refunds
  `,[shop,invoiceId,lineId]);
  const h=history.rows[0];
  if(!h||h.old_full||h.paid_sum!==inv.paid_minor||
      h.previous_credit!==h.all_return_line_credit||
      h.previous_refund!==h.source_refund_sum||
      h.unpaired_refunds||
      BigInt(h.previous_refund)>BigInt(h.previous_credit))
    deny('G16_EXCHANGE_FINANCE_PREVIOUS_LEDGER_INVALID');
  // An apparent paid balance is not necessarily AVAILABLE original customer
  // money. For ACTIVE G16, older externally recorded refunds must be paired
  // to exact original payment rows, with no overdrawn or cross-invoice source.
  // A generic EXCHANGE_CREDIT row is NOT an external cash/bank collection.
  // Reuse the original Agent 3 allocation/correction sources read-only.
  const sourceSchema=await tx.query<{ready:boolean}>(`
    SELECT to_regclass('public.g16_refund_payment_allocations') IS NOT NULL AS ready`);
  if(sourceSchema.rows[0]?.ready!==true)
    deny('G16_EXCHANGE_FINANCE_PAYMENT_ALLOCATION_SCHEMA_REQUIRED');
  const provenance=await tx.query<{
    invalid_source:boolean;invalid_refund:boolean;unallocated_refund:boolean;
    foreign_allocation:boolean;exhausted_payment:boolean
  }>(`
    SELECT
      EXISTS(SELECT 1 FROM invoice_payments p
        WHERE p.shop_id=$1 AND p.invoice_id=$2 AND
        (p.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
         OR p.collected_branch_id IS NULL OR p.received_at IS NULL
         OR p.received_by IS NULL
         OR (p.amount_minor<0 AND
            (to_jsonb(p)->>'g16_correction_source_payment_id' IS NULL
             OR to_jsonb(p)->>'g16_correction_review_id' IS NULL))
         OR (p.amount_minor>=0 AND
            to_jsonb(p)->>'g16_correction_source_payment_id' IS NOT NULL)))
        AS invalid_source,
      EXISTS(SELECT 1 FROM refund_records f
        WHERE f.shop_id=$1 AND f.invoice_id=$2 AND
          (f.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
           OR f.refund_branch_id IS NULL OR f.actor_user_id IS NULL))
        AS invalid_refund,
      EXISTS(SELECT 1 FROM refund_records f
        WHERE f.shop_id=$1 AND f.invoice_id=$2 AND
          f.amount_minor<>(SELECT COALESCE(SUM(a.amount_minor),0)
            FROM g16_refund_payment_allocations a
            WHERE a.shop_id=f.shop_id AND a.invoice_id=f.invoice_id
              AND a.refund_id=f.id)) AS unallocated_refund,
      EXISTS(SELECT 1 FROM g16_refund_payment_allocations a
        LEFT JOIN refund_records f ON f.shop_id=a.shop_id AND f.id=a.refund_id
        LEFT JOIN invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id
        WHERE a.shop_id=$1 AND a.invoice_id=$2 AND
          (f.id IS NULL OR p.id IS NULL OR
           f.invoice_id<>$2 OR p.invoice_id<>$2 OR
           p.amount_minor<=0 OR
           p.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
           p.collected_branch_id IS NULL OR p.received_at IS NULL
           OR p.received_by IS NULL)) AS foreign_allocation,
      EXISTS(SELECT 1 FROM invoice_payments p
        WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.amount_minor>0 AND
        (COALESCE((SELECT SUM(a.amount_minor)
          FROM g16_refund_payment_allocations a
          WHERE a.shop_id=p.shop_id AND a.payment_id=p.id),0)
         +COALESCE((SELECT SUM(-c.amount_minor)
          FROM invoice_payments c
          WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id
            AND to_jsonb(c)->>'g16_correction_source_payment_id'=p.id::text),0)
         >p.amount_minor)) AS exhausted_payment
  `,[shop,invoiceId]);
  const source=provenance.rows[0];
  if(!source||source.invalid_source||source.invalid_refund||
     source.unallocated_refund||source.foreign_allocation||
     source.exhausted_payment)
    deny('G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE');
  const product=await tx.query<{unit_price_minor:string;active:boolean;track_stock:boolean;unit_code:string}>(`
    SELECT unit_price_minor::text,active,track_stock,unit_code FROM catalog_products
    WHERE shop_id=$1 AND id=$2`,[shop,replacementProductId]);
  const replace=product.rows[0];
  if(!replace||!replace.active||!replace.track_stock||replace.unit_code!=='PCS')
    deny('G16_EXCHANGE_FINANCE_REPLACEMENT_INVALID');
  return quoteG16ExactWarrantyFinances({
    originalInvoiceId:invoiceId,originalLineId:lineId,
    originalTotalMinor:inv.total_minor,originalPaidMinor:inv.paid_minor,
    originalDiscountMinor:inv.discount_minor,
    lines:lines.rows.map(l=>({id:l.id,quantity:l.quantity,
      deliveredQuantity:l.delivered_quantity,totalMinor:l.total_minor})),
    priorReturnCreditMinor:h.previous_credit,priorRefundMinor:h.previous_refund,
    selectedPriorReturnedQuantity:h.returned_qty,
    selectedPriorReturnedCreditMinor:h.returned_line_credit,
    replacementPriceMinor:replace.unit_price_minor,
    selectedOriginalUnitCode:actual.unit_code,
    selectedOriginalBaseUnitsPerSellingUnit:actual.selling_factor??'1'
  });
}
