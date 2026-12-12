/**
 * GL05BW — one-snapshot, bounded aggregate of an entire shop's recorded
 * Receipt ↔ Supplier Payable source linkage (up to 10,000 each).
 * No per-receipt IDs or financial approvals leave the database.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SOURCE_SCAN_LIMIT=10000;
const countPattern=/^(0|[1-9][0-9]*)$/;
type SourceAggregate={
 receiptCount:string;payableCount:string;
 missingPayableCount:string;amountMismatchCount:string;unlinkedPayableCount:string
};
const checked=(v:unknown,key:string)=>{
 if(typeof v!=='string'||!countPattern.test(v)||
  BigInt(v)>BigInt(SOURCE_SCAN_LIMIT+1))
  throw Error('GL05BW_INVALID_AGGREGATE_'+key);
 return BigInt(v);
};
export function projectSupplierApSourceAggregate(row:SourceAggregate){
 if(!row||typeof row!=='object')throw Error('GL05BW_MISSING_SOURCE_AGGREGATE');
 const receipts=checked(row.receiptCount,'RECEIPTS');
 const payables=checked(row.payableCount,'PAYABLES');
 const missing=checked(row.missingPayableCount,'MISSING');
 const mismatch=checked(row.amountMismatchCount,'MISMATCH');
 const unlinked=checked(row.unlinkedPayableCount,'UNLINKED');
 const base={
  mode:'SUPPLIER_AP_SOURCE_INTEGRITY_READONLY' as const,
  scanLimit:SOURCE_SCAN_LIMIT,financialPostingStatus:'NO_GO' as const,
  canPostJournal:false as const,bankSettlementVerified:false as const,
  mappingApprovalVerified:false as const,journalAuditVerified:false as const
 };
 // Never describe bounded partial data as exact whole-shop totals.
 if(receipts>BigInt(SOURCE_SCAN_LIMIT)||payables>BigInt(SOURCE_SCAN_LIMIT))
  return {...base,status:'SOURCE_SCAN_OVERFLOW' as const,
   scanComplete:false as const,receiptCount:null,payableCount:null,
   missingPayableCount:null,amountMismatchCount:null,unlinkedPayableCount:null};
 if(missing>receipts||mismatch>receipts-missing||unlinked>payables)
  throw Error('GL05BW_IMPOSSIBLE_SOURCE_COUNTS');
 // Two independent enumerations must yield equal linked-source cardinality.
 // Inconsistent cross-census data are a failed proof, not a "clean" outcome.
 if(receipts-missing!==payables-unlinked)
  throw Error('GL05BW_LINKED_SOURCE_CENSUS_CONFLICT');
 const empty=receipts===0n&&payables===0n;
 const clean=!empty&&missing===0n&&mismatch===0n&&unlinked===0n;
 return {...base,scanComplete:true as const,
  status:empty?'NO_RECORDED_AP_SOURCE' as const:
   clean?'RECORDED_SOURCE_LINKS_MATCH' as const:'RECORDED_SOURCE_CONFLICT' as const,
  receiptCount:row.receiptCount,payableCount:row.payableCount,
  missingPayableCount:row.missingPayableCount,
  amountMismatchCount:row.amountMismatchCount,
  unlinkedPayableCount:row.unlinkedPayableCount};
}

export async function loadSupplierApSourceAggregateTx(tx:PoolClient,shopId:string){
 if(!uuid.test(shopId))throw Error('GL05BW_INVALID_SHOP');
 const q=await tx.query<SourceAggregate>(`
 WITH receipt_source AS MATERIALIZED (
   SELECT r.id,r.total_minor,p.id AS payable_id,
    p.original_amount_minor AS payable_minor
   FROM public.purchase_receipts r
   LEFT JOIN public.purchase_payables p
    ON p.shop_id=r.shop_id AND p.receipt_id=r.id
   WHERE r.shop_id=$1::uuid
   ORDER BY r.id LIMIT 10001
 ), payable_source AS MATERIALIZED (
   SELECT p.id,r.id AS receipt_id
   FROM public.purchase_payables p
   LEFT JOIN public.purchase_receipts r
    ON r.shop_id=p.shop_id AND r.id=p.receipt_id
   WHERE p.shop_id=$1::uuid
   ORDER BY p.id LIMIT 10001
 ), receipt_aggregate AS (
   SELECT COUNT(*)::text AS "receiptCount",
    COUNT(*) FILTER (WHERE payable_id IS NULL)::text AS "missingPayableCount",
    COUNT(*) FILTER (WHERE payable_id IS NOT NULL
      AND payable_minor IS DISTINCT FROM total_minor)::text AS "amountMismatchCount"
   FROM receipt_source
 ), payable_aggregate AS (
   SELECT COUNT(*)::text AS "payableCount",
    COUNT(*) FILTER (WHERE receipt_id IS NULL)::text AS "unlinkedPayableCount"
   FROM payable_source
 )
 SELECT ra.*,pa.* FROM receipt_aggregate ra CROSS JOIN payable_aggregate pa
 `,[shopId]);
 if(q.rows.length!==1)throw Error('GL05BW_NONUNIQUE_SOURCE_AGGREGATE');
 return projectSupplierApSourceAggregate(q.rows[0]);
}
