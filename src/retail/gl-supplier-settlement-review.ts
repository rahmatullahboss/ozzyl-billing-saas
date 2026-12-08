/** GL05AV: read-only recorded supplier settlement / return AP allocation.
 * Intended ONLY for the existing Owner Inventory Asset report's authorized,
 * shop-scoped REPEATABLE READ READ ONLY snapshot. Never a journal/settlement writer.
 * The independently maintained opening-AP scanner remains the source authority.
 */
import type {PoolClient} from 'pg';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const whole=/^(0|[1-9][0-9]*)$/;
const max=9223372036854775807n;
const money=(value:unknown)=>{
 if(typeof value!=='string'||!whole.test(value))throw Error('GL05AV_BAD_INTEGER_SOURCE');
 const n=BigInt(value);
 if(n>max)throw Error('GL05AV_AMOUNT_OVERFLOW');
 return n;
};
const dateOk=(d:unknown)=>d instanceof Date&&!Number.isNaN(d.getTime());
type Row={
 payableId:string;originalMinor:string;receiptMinor:string|null;
 receiptAt:Date|null;payableAt:Date;orderMatches:boolean;
 paidMinor:string;paymentCount:string;paymentBadCount:string;
 returnedCreditMinor:string;apOffsetMinor:string;receivableMinor:string;
 returnCount:string;returnBadCount:string
};
export type SupplierSettlementStatus='NO_RECORDED_SUPPLIER_AP'|
 'RECORDED_AP_SOURCE_CONFLICT'|'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED'|
 'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED'|'SOURCE_SCAN_OVERFLOW';
export type SupplierSettlementReview={
 mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY';status:SupplierSettlementStatus;
 payableCount:string|null;validPayableCount:string|null;conflictPayableCount:string|null;
 paymentCount:string|null;returnCount:string|null;
 originalMinor:string|null;paidMinor:string|null;returnCreditMinor:string|null;
 apOffsetMinor:string|null;refundReceivableAllocationMinor:string|null;
 recordedDueMinor:string|null;scanOverflow:boolean;
 recordedEvidenceOnly:true;cashOrBankDisbursementVerified:false;
 supplierApJournalCovered:false;inventoryAssetJournalCovered:false;
 refundReceiptsReconciled:false;canPostJournal:false
};
const resultBase={
 mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY' as const,
 recordedEvidenceOnly:true as const,cashOrBankDisbursementVerified:false as const,
 supplierApJournalCovered:false as const,inventoryAssetJournalCovered:false as const,
 refundReceiptsReconciled:false as const,canPostJournal:false as const
};
export function projectSupplierSettlementRows(rows:Row[],overflow=false):SupplierSettlementReview{
 if(overflow)return {...resultBase,status:'SOURCE_SCAN_OVERFLOW',scanOverflow:true,
  payableCount:null,validPayableCount:null,conflictPayableCount:null,
  paymentCount:null,returnCount:null,originalMinor:null,paidMinor:null,
  returnCreditMinor:null,apOffsetMinor:null,refundReceivableAllocationMinor:null,
  recordedDueMinor:null};
 if(rows.length>100)throw Error('GL05AV_UNBOUNDED_PAYABLES');
 const seen=new Set<string>();
 let valid=0,conflict=0,original=0n,paid=0n,credit=0n,offset=0n,receivable=0n;
 let payments=0n,returns=0n;
 for(const r of rows){
  if(!uuid.test(r.payableId)||seen.has(r.payableId))throw Error('GL05AV_DUPLICATE_PAYABLE');
  seen.add(r.payableId);
  const value=money(r.originalMinor),p=money(r.paidMinor),c=money(r.returnedCreditMinor),
   o=money(r.apOffsetMinor),rec=money(r.receivableMinor);
  const pc=money(r.paymentCount),rc=money(r.returnCount),
   badP=money(r.paymentBadCount),badR=money(r.returnBadCount);
  if(pc>1000n||rc>1000n||badP>pc||badR>rc)throw Error('GL05AV_BAD_EVENT_COUNT');
  payments+=pc;returns+=rc;
  const good=r.orderMatches===true&&dateOk(r.receiptAt)&&dateOk(r.payableAt)&&
   r.receiptAt!.getTime()<=r.payableAt.getTime()&&
   r.receiptMinor!==null&&money(r.receiptMinor)===value&&
   badP===0n&&badR===0n&&c===o+rec&&c<=value&&p+o<=value;
  if(!good){conflict++;continue;}
  valid++;original+=value;paid+=p;credit+=c;offset+=o;receivable+=rec;
 }
 if(payments>1000n||returns>1000n)throw Error('GL05AV_UNBOUNDED_EVENTS');
 if([original,paid,credit,offset,receivable].some(v=>v>max))
  throw Error('GL05AV_AMOUNT_OVERFLOW');
 const clean=conflict===0;
 const hasAdjustment=payments>0n||returns>0n;
 return {...resultBase,scanOverflow:false,
  status:rows.length===0?'NO_RECORDED_SUPPLIER_AP':
   !clean?'RECORDED_AP_SOURCE_CONFLICT':
   hasAdjustment?'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED':
   'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED',
  payableCount:String(rows.length),validPayableCount:String(valid),
  conflictPayableCount:String(conflict),paymentCount:payments.toString(),
  returnCount:returns.toString(),
  originalMinor:clean?original.toString():null,
  paidMinor:clean?paid.toString():null,
  returnCreditMinor:clean?credit.toString():null,
  apOffsetMinor:clean?offset.toString():null,
  refundReceivableAllocationMinor:clean?receivable.toString():null,
  recordedDueMinor:clean?(original-paid-offset).toString():null};
}
const overflow=()=>projectSupplierSettlementRows([],true);

/** SELECT only. This is a supplementary recorded-evidence source reader, not
 * a claim of GL coverage, cash settlement, or supplier refund receipt matching.
 */
export async function loadSupplierSettlementReviewTx(tx:PoolClient,shopId:string,through:string){
 if(!uuid.test(shopId)||!/^\d{4}-\d{2}-\d{2}$/.test(through))
  throw Error('GL05AV_INVALID_SCOPE');
 const settings=await tx.query<{isolation:string;readonly:string;cutoff:Date;completed:boolean}>(`
  SELECT current_setting('transaction_isolation') AS isolation,
         current_setting('transaction_read_only') AS readonly,
         (($1::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka') AS cutoff,
         (($1::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')<=transaction_timestamp() AS completed
 `,[through]);
 const s=settings.rows[0];
 if(!s||s.isolation!=='repeatable read'||s.readonly!=='on'||!dateOk(s.cutoff)||
   s.completed!==true)throw Error('GL05AV_READONLY_COMPLETED_DAY_REQUIRED');
 const b=[shopId,s.cutoff];
 // Do not compute amounts from a silently truncated history.
 const caps=await tx.query<{n:string}>(`
  SELECT (
   SELECT count(*) FROM(SELECT id FROM purchase_payables
    WHERE shop_id=$1 AND created_at<$2 LIMIT 101) p
  )::text AS n
 `,b);
 if(money(caps.rows[0]?.n)>100n)return overflow();
 for(const table of ['purchase_supplier_payments','purchase_supplier_returns'] as const){
  // Table names are internal hardcoded identifiers, never request input.
  const cap=await tx.query<{n:string}>(
   'SELECT count(*)::text AS n FROM (SELECT id FROM '+table+
   ' WHERE shop_id=$1 AND recorded_at<$2 LIMIT 1001) s',b);
  if(money(cap.rows[0]?.n)>1000n)return overflow();
 }
 const rows=await tx.query<Row>(`
  SELECT p.id AS "payableId",p.original_amount_minor::text AS "originalMinor",
   r.total_minor::text AS "receiptMinor",r.created_at AS "receiptAt",
   p.created_at AS "payableAt",
   (r.order_id=p.order_id AND r.shop_id=p.shop_id) AS "orderMatches",
   pa.paid::text AS "paidMinor",pa.n::text AS "paymentCount",
   pa.bad::text AS "paymentBadCount",
   rt.credit::text AS "returnedCreditMinor",rt.ap::text AS "apOffsetMinor",
   rt.receivable::text AS "receivableMinor",rt.n::text AS "returnCount",
   rt.bad::text AS "returnBadCount"
  FROM purchase_payables p
  LEFT JOIN purchase_receipts r ON r.shop_id=p.shop_id AND r.id=p.receipt_id
  LEFT JOIN LATERAL (
   SELECT COALESCE(sum(v.amount_minor::numeric),0) AS paid,count(*) AS n,
    count(*) FILTER(WHERE v.recorded_at<p.created_at OR v.recorded_at IS NULL
      OR v.amount_minor<=0 OR v.recorded_only IS DISTINCT FROM TRUE) AS bad
   FROM purchase_supplier_payments v WHERE v.shop_id=p.shop_id
     AND v.payable_id=p.id AND v.recorded_at<$2
  ) pa ON TRUE
  LEFT JOIN LATERAL (
   SELECT COALESCE(sum(v.credit_minor::numeric),0) AS credit,
    COALESCE(sum(a.ap_offset_minor::numeric),0) AS ap,
    COALESCE(sum(a.receivable_minor::numeric),0) AS receivable,
    count(*) AS n,
    count(*) FILTER(WHERE v.recorded_at<p.created_at
      OR a.id IS NULL OR a.created_at<v.recorded_at OR a.created_at>=$2
      OR EXISTS(SELECT 1 FROM purchase_supplier_return_allocations a2
       WHERE a2.shop_id=v.shop_id AND a2.return_id=v.id AND a2.id<>a.id)
      OR a.ap_offset_minor<0 OR a.receivable_minor<0
      OR a.ap_offset_minor::numeric+a.receivable_minor::numeric<>v.credit_minor::numeric
      OR NOT EXISTS(
       SELECT 1 FROM stock_movements m WHERE m.shop_id=v.shop_id
       AND m.purchase_supplier_return_id=v.id AND m.product_id=v.product_id
       AND m.kind='SUPPLIER_RETURN'
       AND m.delta_pieces=-v.returned_base_units
       AND m.before_pieces=v.stock_before AND m.after_pieces=v.stock_after
       AND m.created_at<$2)
    ) AS bad
   FROM purchase_supplier_returns v
   LEFT JOIN purchase_supplier_return_allocations a
     ON a.shop_id=v.shop_id AND a.return_id=v.id AND a.payable_id=v.payable_id
   WHERE v.shop_id=p.shop_id AND v.payable_id=p.id AND v.recorded_at<$2
  ) rt ON TRUE
  WHERE p.shop_id=$1 AND p.created_at<$2
  ORDER BY p.id LIMIT 101
 `,b);
 if(rows.rows.length>100)return overflow();
 return projectSupplierSettlementRows(rows.rows);
}
