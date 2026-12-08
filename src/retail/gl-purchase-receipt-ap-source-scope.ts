/** GL05AU — bounded Owner source reconciliation for original GRN/AP.
 * A linked physical purchase receipt and supplier payable is never a
 * posted Inventory Asset / Accounts Payable GL journal.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unsigned=/^(0|[1-9][0-9]*)$/;
export const purchaseApStatuses=[
 'CANDIDATE_NOT_INSTALLED','PURCHASE_SOURCE_SCAN_OVERFLOW',
 'NO_RECORDED_PURCHASE_RECEIPTS','PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT',
 'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP',
 'PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED',
 'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED'
] as const;
export type PurchaseApStatus=typeof purchaseApStatuses[number];
export type PurchaseReceiptApSourceScope={
 mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY';status:PurchaseApStatus;
 receiptCount:string|null;linkedReceiptCount:string|null;
 matchedPayableCount:string|null;missingPayableCount:string|null;
 sourceConflictCount:string|null;settlementOrReturnCount:string|null;
 scanOverflow:boolean;purchaseInventoryJournalsCovered:false;
 supplierApJournalsCovered:false;inventoryAssetReconciled:false;
 canPostJournal:false
};
type Row={
 reviewStatus:string;receiptCount:string|null;linkedReceiptCount:string|null;
 matchedPayableCount:string|null;missingPayableCount:string|null;
 sourceConflictCount:string|null;settlementOrReturnCount:string|null;
 scanOverflow:boolean;purchaseInventoryJournalsCovered:boolean;
 supplierApJournalsCovered:boolean;inventoryAssetReconciled:boolean;
 canPostJournal:boolean
};
const fields=['receiptCount','linkedReceiptCount','matchedPayableCount',
 'missingPayableCount','sourceConflictCount','settlementOrReturnCount'] as const;
export function projectPurchaseReceiptApSourceScope(r:Row):PurchaseReceiptApSourceScope{
 const status=r.reviewStatus as PurchaseApStatus;
 if(!purchaseApStatuses.includes(status)||status==='CANDIDATE_NOT_INSTALLED'||
    r.purchaseInventoryJournalsCovered!==false||
    r.supplierApJournalsCovered!==false||r.inventoryAssetReconciled!==false||
    r.canPostJournal!==false||typeof r.scanOverflow!=='boolean')
   throw Error('GL05AU_UNSAFE_PURCHASE_LEDGER_CLAIM');
 const overflow=status==='PURCHASE_SOURCE_SCAN_OVERFLOW';
 if(overflow!==r.scanOverflow||
   overflow!==fields.every(k=>r[k]===null))
  throw Error('GL05AU_SOURCE_CENSUS_INCOMPLETE');
 if(!overflow){
  if(fields.some(k=>r[k]===null||!unsigned.test(r[k])||
    BigInt(r[k])>100n))throw Error('GL05AU_BAD_SOURCE_COUNT');
  const [n,linked,matched,missing,conflict,settlement]=
   fields.map(k=>BigInt(r[k]!));
  if(linked>n||matched>n||missing>n||conflict>n||settlement>n||
     matched+missing>n||matched+missing+conflict<n||
     (status==='NO_RECORDED_PURCHASE_RECEIPTS'&&
      (n!==0n||linked!==0n||matched!==0n||missing!==0n||
       conflict!==0n||settlement!==0n))||
     (status==='PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT'&&conflict===0n)||
     (status==='PURCHASE_RECEIPT_WITHOUT_RECORDED_AP'&&
      (conflict!==0n||missing===0n))||
     (status==='PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED'&&
      (conflict!==0n||missing!==0n||settlement===0n))||
     (status==='INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED'&&
      (n===0n||linked!==n||matched!==n||
       missing!==0n||conflict!==0n||settlement!==0n)))
   throw Error('GL05AU_CONTRADICTORY_SOURCE_COUNTS');
 }
 return {mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY',status,
  receiptCount:r.receiptCount,linkedReceiptCount:r.linkedReceiptCount,
  matchedPayableCount:r.matchedPayableCount,
  missingPayableCount:r.missingPayableCount,
  sourceConflictCount:r.sourceConflictCount,
  settlementOrReturnCount:r.settlementOrReturnCount,
  scanOverflow:r.scanOverflow,purchaseInventoryJournalsCovered:false,
  supplierApJournalsCovered:false,inventoryAssetReconciled:false,
  canPostJournal:false};
}

type SourceRow={
 receiptId:string;receiptMinor:string;receiptAt:Date;
 lineCount:string;lineMinor:string;badLines:string;
 payableId:string|null;payableMinor:string|null;payableAt:Date|null;
 settlementSeen:boolean
};
const dateOk=(v:unknown)=>v instanceof Date&&!Number.isNaN(v.getTime());
const maxMoney=9223372036854775807n;
const numeric=(v:unknown)=>typeof v==='string'&&unsigned.test(v)&&BigInt(v)<=maxMoney
 ?BigInt(v):null;
const baseFlags={
 purchaseInventoryJournalsCovered:false,supplierApJournalsCovered:false,
 inventoryAssetReconciled:false,canPostJournal:false
} as const;
const overflow=()=>projectPurchaseReceiptApSourceScope({
 reviewStatus:'PURCHASE_SOURCE_SCAN_OVERFLOW',receiptCount:null,
 linkedReceiptCount:null,matchedPayableCount:null,missingPayableCount:null,
 sourceConflictCount:null,settlementOrReturnCount:null,scanOverflow:true,
 ...baseFlags
});

/** GL05AU direct Owner source scan. Uses the already authorized shop-scoped
 * REPEATABLE READ READ ONLY transaction, without introducing a new SQL function,
 * migration, GL writer or second supplier payable authority.
 *
 * A physical GRN match is not journal certification. Raw rows and line count
 * have hard caps, and all SELECTs are constrained to the same shop and Dhaka
 * completed-day cutoff.
 */
export async function loadPurchaseReceiptApSourceScopeTx(
 tx:PoolClient,shopId:string,through:string):Promise<PurchaseReceiptApSourceScope>{
 if(!uuid.test(shopId)||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(through))
  throw Error('GL05AU_INVALID_SCOPE');
 const meta=await tx.query<{
   isolation:string;readonly:string;cutoff:Date;completed:boolean
 }>([
  "SELECT current_setting('transaction_isolation') AS isolation,",
  "current_setting('transaction_read_only') AS readonly,",
  "(($1::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka') AS cutoff,",
  "(($1::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')<=transaction_timestamp() AS completed"
 ].join(' '),[through]);
 const m=meta.rows[0];
 if(!m||m.isolation!=='repeatable read'||m.readonly!=='on'||
   !dateOk(m.cutoff)||m.completed!==true)
  throw Error('GL05AU_READONLY_COMPLETED_DAY_REQUIRED');
 const params=[shopId,m.cutoff];
 const cap=await tx.query<{receipts:string;lines:string}>([
  "SELECT (SELECT count(*) FROM (SELECT id FROM purchase_receipts",
  " WHERE shop_id=$1 AND created_at<$2 LIMIT 101) r)::text AS receipts,",
  " (SELECT count(*) FROM (SELECT l.id FROM purchase_receipt_lines l",
  " JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id",
  " WHERE r.shop_id=$1 AND r.created_at<$2 LIMIT 1001) s)::text AS lines"
 ].join(' '),params);
 const caps=cap.rows[0];
 if(!caps||numeric(caps.receipts)===null||numeric(caps.lines)===null)
  throw Error('GL05AU_SOURCE_CAP_MISSING');
 if(BigInt(caps.receipts)>100n||BigInt(caps.lines)>1000n)return overflow();
 const sql=[
  "SELECT r.id AS \"receiptId\",r.total_minor::text AS \"receiptMinor\",",
  "r.created_at AS \"receiptAt\",",
  "COALESCE(l.n,0)::text AS \"lineCount\",",
  "COALESCE(l.total,0)::text AS \"lineMinor\",",
  "COALESCE(l.bad,0)::text AS \"badLines\",",
  "p.id AS \"payableId\",p.original_amount_minor::text AS \"payableMinor\",",
  "p.created_at AS \"payableAt\",",
  "COALESCE(s.seen,false) AS \"settlementSeen\"",
  "FROM purchase_receipts r",
  "LEFT JOIN LATERAL (",
  " SELECT count(*) AS n,COALESCE(sum(l.received_cost_minor::numeric),0) AS total,",
  " count(*) FILTER(WHERE l.order_id IS DISTINCT FROM r.order_id",
  " OR NOT EXISTS(",
  "  SELECT 1 FROM purchase_order_lines ol",
  "  JOIN stock_movements sm ON sm.shop_id=l.shop_id",
  "   AND sm.purchase_receipt_line_id=l.id AND sm.product_id=l.product_id",
  "   AND sm.kind='PURCHASE'",
  "  JOIN cogs_stock_events e ON e.shop_id=sm.shop_id",
  "   AND e.stock_movement_id=sm.id AND e.product_id=sm.product_id",
  "   AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id=l.id",
  "  WHERE ol.shop_id=l.shop_id AND ol.id=l.purchase_order_line_id",
  "   AND ol.purchase_order_id=l.order_id AND ol.product_id=l.product_id",
  "   AND ol.base_units_per_pack>0 AND l.received_pack_quantity>0",
  "   AND l.received_base_units=l.received_pack_quantity*ol.base_units_per_pack",
  "   AND l.received_cost_minor=round(l.received_pack_quantity*ol.unit_cost_minor)",
  "   AND l.stock_after=l.stock_before+l.received_base_units",
  "   AND sm.before_pieces=l.stock_before AND sm.after_pieces=l.stock_after",
  "   AND sm.delta_pieces=l.received_base_units",
  "   AND sm.created_at>=r.created_at AND sm.created_at<$2",
  "   AND e.recorded_at>=sm.created_at AND e.recorded_at<$2",
  "   AND e.on_hand_before=sm.before_pieces AND e.on_hand_after=sm.after_pieces",
  "   AND e.physical_base=sm.delta_pieces AND e.valuation_version>=2",
  "   AND e.cost_minor IS NULL AND e.unknown_reason='NON_SALE_PURCHASE_ASSET'",
  "   AND e.asset_after-e.asset_before=l.received_cost_minor",
  "   AND e.unknown_before=0 AND e.unknown_after=0",
  " )) AS bad",
  " FROM purchase_receipt_lines l",
  " WHERE l.shop_id=r.shop_id AND l.receipt_id=r.id",
  ") l ON TRUE",
  "LEFT JOIN purchase_payables p ON p.shop_id=r.shop_id AND p.receipt_id=r.id",
  "LEFT JOIN LATERAL (",
  " SELECT EXISTS(SELECT 1 FROM purchase_supplier_payments v",
  "  WHERE v.shop_id=r.shop_id AND v.payable_id=p.id AND v.recorded_at<$2)",
  " OR EXISTS(SELECT 1 FROM purchase_supplier_returns v",
  "  WHERE v.shop_id=r.shop_id AND v.payable_id=p.id AND v.recorded_at<$2) AS seen",
  ") s ON TRUE",
  "WHERE r.shop_id=$1 AND r.created_at<$2",
  "ORDER BY r.id LIMIT 101"
 ].join(' ');
 const result=await tx.query<SourceRow>(sql,params);
 if(result.rows.length>100)return overflow();
 let linked=0,matched=0,missing=0,conflicts=0,settlement=0;
 const seen=new Set<string>();
 for(const row of result.rows){
  if(!uuid.test(row.receiptId)||seen.has(row.receiptId))
   throw Error('GL05AU_DUPLICATE_RECEIPT');
  seen.add(row.receiptId);
  const rec=numeric(row.receiptMinor),line=numeric(row.lineMinor),
   count=numeric(row.lineCount),bad=numeric(row.badLines);
  const physical=rec!==null&&line!==null&&count!==null&&bad!==null&&
   count>0n&&bad===0n&&line===rec&&dateOk(row.receiptAt);
  if(physical)linked++;
  let payableConflict=false;
  if(!row.payableId||!dateOk(row.payableAt)||row.payableAt!.getTime()>=m.cutoff.getTime()){
   missing++;
  }else{
   const amount=numeric(row.payableMinor);
   if(amount===null||amount!==rec||!dateOk(row.receiptAt)||
      row.payableAt!.getTime()<row.receiptAt.getTime()){
    payableConflict=true;
   }else{
    matched++;
   }
  }
  if(!physical||payableConflict)conflicts++;
  if(row.settlementSeen===true)settlement++;
  else if(row.settlementSeen!==false)throw Error('GL05AU_BAD_SETTLEMENT_INDICATOR');
 }
 const n=result.rows.length;
 const status=n===0?'NO_RECORDED_PURCHASE_RECEIPTS':
  conflicts>0?'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT':
  missing>0?'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP':
  settlement>0?'PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED':
  'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED';
 return projectPurchaseReceiptApSourceScope({
  reviewStatus:status,receiptCount:String(n),
  linkedReceiptCount:String(linked),matchedPayableCount:String(matched),
  missingPayableCount:String(missing),sourceConflictCount:String(conflicts),
  settlementOrReturnCount:String(settlement),scanOverflow:false,...baseFlags
 });
}
