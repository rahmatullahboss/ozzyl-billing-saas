/**
 * GL05BZ — Owner read-only bounded supplier payment method diagnostics.
 * Recorded-only merchant statements are not verified bank/cash disbursement.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const integer=/^(0|[1-9][0-9]*)$/;
const CAP=10000n;
const MAX_TOTAL=9007199254740991n*CAP;
type PaymentCounts={
 paymentCount:string;cashCount:string;bankCount:string;mobileCount:string;
 invalidSourceCount:string;cashMinor:string;bankMinor:string;mobileMinor:string
};
function count(value:unknown,key:string){
 if(typeof value!=='string'||!integer.test(value)||BigInt(value)>CAP+1n)
  throw Error('GL05BZ_INVALID_COUNT_'+key);
 return BigInt(value);
}
function amount(value:unknown,key:string){
 if(typeof value!=='string'||!integer.test(value)||BigInt(value)>MAX_TOTAL)
  throw Error('GL05BZ_INVALID_TOTAL_'+key);
 return BigInt(value);
}
export function projectSupplierPaymentEvidence(row:PaymentCounts){
 if(!row||typeof row!=='object')throw Error('GL05BZ_MISSING_AGGREGATE');
 const n=count(row.paymentCount,'PAYMENTS');
 const cash=count(row.cashCount,'CASH'),bank=count(row.bankCount,'BANK');
 const mobile=count(row.mobileCount,'MOBILE'),invalid=count(row.invalidSourceCount,'BAD');
 const base={
  mode:'SUPPLIER_AP_PAYMENT_METHOD_EVIDENCE_READONLY' as const,
  scanLimit:Number(CAP),
  canPostJournal:false as const,
  bankDisbursementVerified:false as const,
  cashHandoverVerified:false as const,
  mobileDisbursementVerified:false as const,
  supplierSettlementCertified:false as const,
  approvedMappingVerified:false as const
 };
 const empty={paymentCount:null,cashCount:null,bankCount:null,mobileCount:null,
  invalidSourceCount:null,cashMinor:null,bankMinor:null,mobileMinor:null};
 if(n>CAP)return {...base,status:'PAYMENT_SCAN_OVERFLOW' as const,
  scanComplete:false as const,...empty};
 const a=amount(row.cashMinor,'CASH'),b=amount(row.bankMinor,'BANK'),
  c=amount(row.mobileMinor,'MOBILE');
 if(cash+bank+mobile!==n||invalid>n||
  (cash===0n&&a!==0n)||(bank===0n&&b!==0n)||(mobile===0n&&c!==0n)||
  (cash>0n&&a<cash)||(bank>0n&&b<bank)||(mobile>0n&&c<mobile))
  throw Error('GL05BZ_AGGREGATE_CONFLICT');
 const conflict=invalid>0n;
 return {...base,status:n===0n?'NO_RECORDED_SUPPLIER_PAYMENTS' as const:
  conflict?'RECORDED_PAYMENT_SOURCE_CONFLICT' as const:
   'RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED' as const,
  scanComplete:true as const,
  paymentCount:row.paymentCount,cashCount:row.cashCount,
  bankCount:row.bankCount,mobileCount:row.mobileCount,
  invalidSourceCount:row.invalidSourceCount,
  cashMinor:conflict?null:row.cashMinor,
  bankMinor:conflict?null:row.bankMinor,
  mobileMinor:conflict?null:row.mobileMinor};
}
export async function loadSupplierPaymentEvidenceTx(tx:PoolClient,shopId:string){
 if(!uuid.test(shopId))throw Error('GL05BZ_INVALID_SHOP');
 const result=await tx.query<PaymentCounts>(`
 WITH recorded AS MATERIALIZED (
  SELECT pay.id,pay.method,pay.amount_minor,pay.recorded_only,
   pay.recorded_at,p.id AS linked_payable_id,p.created_at AS payable_at
  FROM public.purchase_supplier_payments pay
  LEFT JOIN public.purchase_payables p
   ON p.shop_id=pay.shop_id AND p.id=pay.payable_id
  WHERE pay.shop_id=$1::uuid
  ORDER BY pay.id LIMIT 10001
 )
 SELECT COUNT(*)::text AS "paymentCount",
  COUNT(*) FILTER (WHERE method='CASH')::text AS "cashCount",
  COUNT(*) FILTER (WHERE method='MANUAL_BANK')::text AS "bankCount",
  COUNT(*) FILTER (WHERE method='MANUAL_MOBILE')::text AS "mobileCount",
  COUNT(*) FILTER (WHERE linked_payable_id IS NULL
   OR recorded_only IS DISTINCT FROM TRUE
   OR recorded_at<payable_at OR recorded_at IS NULL
   OR amount_minor<=0)::text AS "invalidSourceCount",
  COALESCE(SUM(amount_minor) FILTER(WHERE method='CASH'),0)::text AS "cashMinor",
  COALESCE(SUM(amount_minor) FILTER(WHERE method='MANUAL_BANK'),0)::text AS "bankMinor",
  COALESCE(SUM(amount_minor) FILTER(WHERE method='MANUAL_MOBILE'),0)::text AS "mobileMinor"
 FROM recorded`,[shopId]);
 if(result.rows.length!==1)throw Error('GL05BZ_NONUNIQUE_AGGREGATE');
 return projectSupplierPaymentEvidence(result.rows[0]);
}
