/**
 * GL05BT — bounded, shop-scoped read-only receipt/payable source integrity.
 * Invariant: linked source amounts are NOT bank evidence or journal approval.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const minor=/^(0|[1-9][0-9]*)$/;
const LIMIT=100;
type ReceiptRow={receiptId:string;receiptMinor:string;payableId:string|null;payableMinor:string|null};
type PayableRow={payableId:string};
export function projectSupplierApSourceCensus(receipts:ReceiptRow[],payables:PayableRow[]){
 if(!Array.isArray(receipts)||!Array.isArray(payables)||
  receipts.length>LIMIT+1||payables.length>LIMIT+1)throw Error('GL05BT_INVALID_BOUNDS');
 const base={
  mode:'SUPPLIER_AP_SOURCE_INTEGRITY_READONLY' as const,
  scanLimit:LIMIT,financialPostingStatus:'NO_GO' as const,
  canPostJournal:false as const,bankSettlementVerified:false as const,
  mappingApprovalVerified:false as const,journalAuditVerified:false as const
 };
 if(receipts.length>LIMIT||payables.length>LIMIT)return {
  ...base,status:'SOURCE_SCAN_OVERFLOW' as const,scanComplete:false as const,
  receiptCount:null,payableCount:null,missingPayableCount:null,
  amountMismatchCount:null,unlinkedPayableCount:null
 };
 const receiptIds=new Set<string>(),payableIds=new Set<string>();
 let missing=0,mismatch=0;
 for(const r of receipts){
  if(!r||!uuid.test(r.receiptId)||receiptIds.has(r.receiptId)||
    !minor.test(r.receiptMinor)||BigInt(r.receiptMinor)>9007199254740991n)
   throw Error('GL05BT_INVALID_RECEIPT');
  receiptIds.add(r.receiptId);
  if(r.payableId===null){
   if(r.payableMinor!==null)throw Error('GL05BT_INVALID_MISSING_AP');
   missing++;continue;
  }
  if(!uuid.test(r.payableId)||payableIds.has(r.payableId)||
    typeof r.payableMinor!=='string'||!minor.test(r.payableMinor)||
    BigInt(r.payableMinor)>9007199254740991n)
   throw Error('GL05BT_INVALID_PAYABLE');
  payableIds.add(r.payableId);
  if(BigInt(r.receiptMinor)!==BigInt(r.payableMinor))mismatch++;
 }
 const allPayables=new Set<string>();
 for(const p of payables){
  if(!p||!uuid.test(p.payableId)||allPayables.has(p.payableId))
   throw Error('GL05BT_INVALID_PAYABLE_CENSUS');
  allPayables.add(p.payableId);
 }
 const unlinked=[...allPayables].filter(id=>!payableIds.has(id)).length;
 if(payableIds.size>allPayables.size||[...payableIds].some(id=>!allPayables.has(id)))
  throw Error('GL05BT_PAYABLE_CENSUS_CONFLICT');
 const empty=receipts.length===0&&payables.length===0;
 const linked=!empty&&missing===0&&mismatch===0&&unlinked===0;
 return {...base,scanComplete:true as const,
  status:empty?'NO_RECORDED_AP_SOURCE' as const:
   linked?'RECORDED_SOURCE_LINKS_MATCH' as const:'RECORDED_SOURCE_CONFLICT' as const,
  receiptCount:String(receipts.length),payableCount:String(payables.length),
  missingPayableCount:String(missing),amountMismatchCount:String(mismatch),
  unlinkedPayableCount:String(unlinked)
 };
}
export async function loadSupplierApSourceCensusTx(tx:PoolClient,shopId:string){
 if(!uuid.test(shopId))throw Error('GL05BT_INVALID_SHOP');
 const receipts=await tx.query<ReceiptRow>(`
  SELECT r.id AS "receiptId",r.total_minor::text AS "receiptMinor",
   p.id AS "payableId",p.original_amount_minor::text AS "payableMinor"
  FROM public.purchase_receipts r
  LEFT JOIN public.purchase_payables p
   ON p.shop_id=r.shop_id AND p.receipt_id=r.id
  WHERE r.shop_id=$1::uuid
  ORDER BY r.created_at DESC,r.id DESC LIMIT 101`,[shopId]);
 const payables=await tx.query<PayableRow>(`
  SELECT id AS "payableId" FROM public.purchase_payables
  WHERE shop_id=$1::uuid ORDER BY created_at DESC,id DESC LIMIT 101`,[shopId]);
 return projectSupplierApSourceCensus(receipts.rows,payables.rows);
}
