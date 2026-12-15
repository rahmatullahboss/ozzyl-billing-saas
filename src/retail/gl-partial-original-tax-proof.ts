/** GL05AS — validate a separately authenticated, PRIVATE original-tax readback.
 * Not a return tax allocation, cash settlement, AR writer or posting grant.
 * The normal app role MUST NOT query invoice_tax_snapshots directly.
 */
import type {InvoiceFinancialSource} from './gl-partial-tax-receivable-review.js';

export type GL05ASProofResult={
 mode:'GL05AS_PRIVATE_ORIGINAL_TAX_SOURCE_ONLY';
 status:'MATCHED_NOT_ALLOCATED'|'BLOCKED';
 shopId:string|null;invoiceId:string|null;
 financialSource:InvoiceFinancialSource|null;
 originalTaxMinor:string|null;
 taxAllocationMinor:null;
 canPostJournal:false;
 taxAdjustmentPosted:false;
 refundSettlementVerified:false;
 blockers:readonly string[];
};
const MAX=9007199254740991n;
const amount=(v:unknown):bigint|null=>
 typeof v==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(v)&&BigInt(v)<=MAX?BigInt(v):null;
const fields=[
 'shopId','invoiceId','invoiceTotalMinor','invoicePaidMinor',
 'invoiceDiscountMinor','lineGrossMinor','lineCount','taxSnapshotCount',
 'taxSubtotalMinor','taxMinor','taxTotalMinor','taxRateBps',
 'taxPolicyVersion','taxCalculationMode'
] as const;
const taxFields=['taxSubtotalMinor','taxMinor','taxTotalMinor','taxRateBps',
 'taxPolicyVersion','taxCalculationMode'] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const empty=(blockers:string[]):GL05ASProofResult=>({
 mode:'GL05AS_PRIVATE_ORIGINAL_TAX_SOURCE_ONLY',status:'BLOCKED',
 shopId:null,invoiceId:null,financialSource:null,originalTaxMinor:null,taxAllocationMinor:null,
 canPostJournal:false,taxAdjustmentPosted:false,refundSettlementVerified:false,blockers
});
/** Require the protected proof to match the existing app-visible invoice source
 * byte for byte before promoting *original* tax evidence in a private review.
 */
export function assessPrivateOriginalTaxProof(
 shopId:string,invoiceId:string,appSafe:InvoiceFinancialSource,
 raw:unknown
):GL05ASProofResult{
 if(!uuid.test(shopId)||!uuid.test(invoiceId))return empty(['INVALID_REQUEST_ID']);
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||
   Object.keys(raw).sort().join('|')!==[...fields].sort().join('|'))
  return empty(['PRIVILEGED_PROOF_SHAPE_INVALID']);
 const p=raw as Record<(typeof fields)[number],unknown>;
 if(p.shopId!==shopId||p.invoiceId!==invoiceId)
  return empty(['PRIVILEGED_PROOF_TENANT_OR_INVOICE_MISMATCH']);
 const orig=['invoiceTotalMinor','invoicePaidMinor','invoiceDiscountMinor',
  'lineGrossMinor','lineCount'] as const;
 if(orig.some(k=>typeof p[k]!=='string'||p[k]!==appSafe[k])||
    appSafe.taxSnapshotCount!==null||
    taxFields.some(k=>appSafe[k]!==null))
  return empty(['ORIGINAL_APP_SOURCE_CHANGED_OR_ALREADY_PRIVILEGED']);
 const total=amount(p.invoiceTotalMinor),paid=amount(p.invoicePaidMinor),
  gross=amount(p.lineGrossMinor),discount=amount(p.invoiceDiscountMinor),
  count=amount(p.lineCount),snapshots=amount(p.taxSnapshotCount);
 if(total===null||total===0n||paid===null||paid>total||
    gross===null||gross>MAX||discount===null||discount>gross||
    count===null||count<1n||count>1000n||
    snapshots===null||(snapshots!==0n&&snapshots!==1n))
  return empty(['ORIGINAL_FINANCIAL_SOURCE_INVALID']);
 const net=gross-discount;
 if(net<=0n)return empty(['ORIGINAL_NET_INVALID']);
 let originalTax:bigint;
 if(snapshots===0n){
  if(taxFields.some(k=>p[k]!==null)||net!==total)
   return empty(['LEGACY_TAX_SNAPSHOT_ABSENCE_UNVERIFIED']);
  originalTax=0n;
 }else{
  const subtotal=amount(p.taxSubtotalMinor),tax=amount(p.taxMinor),
   taxTotal=amount(p.taxTotalMinor),rate=amount(p.taxRateBps),
   policy=amount(p.taxPolicyVersion);
  if(subtotal===null||tax===null||taxTotal===null||rate===null||
      rate>10000n||policy===null||p.taxCalculationMode!=='EXCLUSIVE'||
      subtotal!==net||subtotal+tax!==total||taxTotal!==total||
      tax!==(subtotal*rate+5000n)/10000n)
   return empty(['ORIGINAL_TAX_SNAPSHOT_UNVERIFIED']);
  originalTax=tax;
 }
 const source:InvoiceFinancialSource={
  ...appSafe,
  taxSnapshotCount:p.taxSnapshotCount as string,
  taxSubtotalMinor:p.taxSubtotalMinor as string|null,
  taxMinor:p.taxMinor as string|null,
  taxTotalMinor:p.taxTotalMinor as string|null,
  taxRateBps:p.taxRateBps as string|null,
  taxPolicyVersion:p.taxPolicyVersion as string|null,
  taxCalculationMode:p.taxCalculationMode as string|null
 };
 return {
  mode:'GL05AS_PRIVATE_ORIGINAL_TAX_SOURCE_ONLY',
  status:'MATCHED_NOT_ALLOCATED',shopId,invoiceId,financialSource:source,
  originalTaxMinor:originalTax.toString(),taxAllocationMinor:null,
  canPostJournal:false,taxAdjustmentPosted:false,refundSettlementVerified:false,
  blockers:[]
 };
}
