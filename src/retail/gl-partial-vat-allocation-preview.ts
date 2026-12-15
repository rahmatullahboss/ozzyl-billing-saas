/** GL05AT-ZV — Taxed tracked Partial Return allocation *hypothesis*.
 * Original R09 EXCLUSIVE snapshot is validated by the separate Owner-private
 * GL05AS proof. Return proposals are NOT canonical G16 records; G16 SQL236
 * currently rejects positive-VAT invoice totals. Never use the preview for
 * customer credit, tax adjustment, journal, payment or settlement.
 */
import type {GL05ASProofResult} from './gl-partial-original-tax-proof.js';
import type {OriginalLineWitness} from './gl-partial-return-credit-replay.js';

export type VatReturnProposal={
 documentId:string;
 lines:readonly {invoiceLineId:string;quantity:string}[];
};
export type VatAllocationPreviewInput={
 shopId:string;invoiceId:string;originalTax:GL05ASProofResult;
 invoiceLines:readonly OriginalLineWitness[];
 proposedDocuments:readonly VatReturnProposal[];
};
export type VatLinePreview={
 invoiceLineId:string;quantity:string;
 proposedNetCreditMinor:string;proposedVatCreditMinor:string;
 proposedCombinedCreditMinor:string;
};
export type VatDocumentPreview={
 documentId:string;
 proposedNetCreditMinor:string;proposedVatCreditMinor:string;
 proposedCombinedCreditMinor:string;additionalRefundRequiredMinor:string;
 lines:readonly VatLinePreview[];
};
export type VatAllocationPreview={
 mode:'GL05AT_ZV_UNAPPROVED_ORIGINAL_EXCLUSIVE_TAX_PREVIEW';
 status:'BLOCKED'|'TAX_NOT_APPLICABLE'|'POLICY_REVIEW_REQUIRED';
 originalNetMinor:string|null;originalTaxMinor:string|null;
 originalInvoiceTotalMinor:string|null;
 proposedTaxCreditMinor:string|null;
 proposedRevenueReductionMinor:string|null;
 proposedTotalCreditMinor:string|null;
 remainingRecordedDueBeforeSettlementMinor:string|null;
 suggestedDocuments:readonly VatDocumentPreview[];
 taxAllocationMinor:null;taxAllocationApproved:false;
 taxAdjustmentPosted:false;receivableJournalPosted:false;
 independentSettlementVerified:false;canPostJournal:false;
 blockers:readonly string[];
};
const MAX=9007199254740991n,MAX_QTY=1000000000n;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num=(x:unknown):bigint|null=>typeof x==='string'&&
 /^(0|[1-9][0-9]{0,15})$/.test(x)&&BigInt(x)<=MAX?BigInt(x):null;
const base={
 mode:'GL05AT_ZV_UNAPPROVED_ORIGINAL_EXCLUSIVE_TAX_PREVIEW' as const,
 taxAllocationMinor:null,taxAllocationApproved:false as const,
 taxAdjustmentPosted:false as const,receivableJournalPosted:false as const,
 independentSettlementVerified:false as const,canPostJournal:false as const
};
const blocked=(tag:string):VatAllocationPreview=>({
 ...base,status:'BLOCKED',originalNetMinor:null,originalTaxMinor:null,
 originalInvoiceTotalMinor:null,proposedTaxCreditMinor:null,
 proposedRevenueReductionMinor:null,proposedTotalCreditMinor:null,
 remainingRecordedDueBeforeSettlementMinor:null,
 suggestedDocuments:[],blockers:[tag]
});
export function previewG16VatReturnAllocation(
 input:VatAllocationPreviewInput
):VatAllocationPreview{
 if(!input||!uuid.test(input.shopId)||!uuid.test(input.invoiceId))
  return blocked('INVALID_SHOP_OR_INVOICE');
 const {shopId,invoiceId,originalTax,invoiceLines,proposedDocuments}=input;
 if(!originalTax||originalTax.mode!=='GL05AS_PRIVATE_ORIGINAL_TAX_SOURCE_ONLY'||
  originalTax.status!=='MATCHED_NOT_ALLOCATED'||
  originalTax.shopId!==shopId||originalTax.invoiceId!==invoiceId||
  !Array.isArray(originalTax.blockers)||originalTax.blockers.length!==0||
  originalTax.canPostJournal!==false||originalTax.taxAllocationMinor!==null||
  originalTax.taxAdjustmentPosted!==false||
  originalTax.refundSettlementVerified!==false)
  return blocked('OWNER_PRIVATE_ORIGINAL_TAX_PROOF_REQUIRED');
 const source=originalTax.financialSource;
 const total=num(source?.invoiceTotalMinor),paid=num(source?.invoicePaidMinor),
  gross=num(source?.lineGrossMinor),discount=num(source?.invoiceDiscountMinor),
  tax=num(originalTax.originalTaxMinor),rate=num(source?.taxRateBps),
  snapshotNet=num(source?.taxSubtotalMinor),
  policyVersion=num(source?.taxPolicyVersion);
 if(!source||total===null||total<1n||paid===null||paid>total||
   gross===null||gross<1n||discount===null||discount>gross||
   tax===null||source.taxSnapshotCount!=='1'||
   rate===null||rate>10000n||policyVersion===null||
   source.taxCalculationMode!=='EXCLUSIVE'||
   snapshotNet===null||snapshotNet===0n||snapshotNet!==gross-discount||
   snapshotNet+tax!==total||source.taxTotalMinor!==total.toString()||
   source.taxMinor!==tax.toString()||
   tax!==(snapshotNet*rate+5000n)/10000n)
  return blocked('ORIGINAL_EXCLUSIVE_TAX_SOURCE_INCONSISTENT');
 if(tax===0n)return {...blocked('ORIGINAL_TAX_ZERO'),
  status:'TAX_NOT_APPLICABLE',blockers:[]};
 if(!Array.isArray(invoiceLines)||!Array.isArray(proposedDocuments)||
  invoiceLines.length<1||invoiceLines.length>100||
  proposedDocuments.length<1||proposedDocuments.length>50||
  source.lineCount!==String(invoiceLines.length))
  return blocked('BOUNDED_ORIGINAL_LINES_AND_DOCUMENTS_REQUIRED');
 const sorted=[...invoiceLines].sort((a,b)=>{
  const x=num(a?.lineNo)??0n,y=num(b?.lineNo)??0n;
  return x<y?-1:x>y?1:String(a?.invoiceLineId).localeCompare(String(b?.invoiceLineId));
 });
 const lines=new Map<string,{qty:bigint;net:bigint;tax:bigint;returned:bigint}>();
 let sumGross=0n,allocatedNet=0n,allocatedTax=0n;
 for(const [i,l] of sorted.entries()){
  const value=num(l?.grossMinor),qty=num(l?.quantity),lineNo=num(l?.lineNo);
  if(!l||l.shopId!==shopId||l.invoiceId!==invoiceId||
    !uuid.test(l.invoiceLineId)||lines.has(l.invoiceLineId)||
    value===null||value===0n||qty===null||qty===0n||qty>MAX_QTY||
    lineNo===null||lineNo>1000000n)
   return blocked('INVALID_OR_DUPLICATE_ORIGINAL_LINE');
  sumGross+=value;
  if(sumGross>MAX)return blocked('GROSS_EXCEEDS_SAFE_INTEGER');
  const net=i===sorted.length-1?snapshotNet-allocatedNet:
   (value*snapshotNet)/gross;
  if(net<=0n||net>snapshotNet-allocatedNet)
   return blocked('NONPOSITIVE_OR_OVERALLOCATED_LINE_NET');
  const lineTax=i===sorted.length-1?tax-allocatedTax:(net*tax)/snapshotNet;
  if(lineTax<0n||lineTax>tax-allocatedTax)
   return blocked('ORIGINAL_LINE_TAX_ALLOCATION_INVALID');
  allocatedNet+=net;allocatedTax+=lineTax;
  lines.set(l.invoiceLineId,{qty,net,tax:lineTax,returned:0n});
 }
 if(sumGross!==gross||allocatedNet!==snapshotNet||allocatedTax!==tax)
  return blocked('ORIGINAL_NET_TAX_LINE_CEILING_MISMATCH');
 const seenDocs=new Set<string>();
 const proposals:VatDocumentPreview[]=[];
 let returnedLines=0,creditedNet=0n,creditedTax=0n;
 for(const d of proposedDocuments){
  if(!d||!uuid.test(d.documentId)||seenDocs.has(d.documentId)||
   !Array.isArray(d.lines)||d.lines.length<1||d.lines.length>50)
   return blocked('INVALID_DUPLICATE_OR_UNBOUNDED_DOCUMENT');
  seenDocs.add(d.documentId);
  const seenLines=new Set<string>();
  const part:VatLinePreview[]=[];
  let docNet=0n,docTax=0n;
  for(const row of d.lines){
   returnedLines++;
   const l=row?lines.get(row.invoiceLineId):null,qty=num(row?.quantity);
   if(returnedLines>500||!row||!uuid.test(row.invoiceLineId)||
    !l||seenLines.has(row.invoiceLineId)||qty===null||qty===0n||
    l.returned+qty>l.qty)
    return blocked('RETURN_LINE_ID_DUPLICATE_OR_QUANTITY_EXCEEDED');
   seenLines.add(row.invoiceLineId);
   const before=l.returned,after=before+qty;
   const netCredit=(l.net*after)/l.qty-(l.net*before)/l.qty;
   const taxCredit=(l.tax*after)/l.qty-(l.tax*before)/l.qty;
   if(netCredit<0n||taxCredit<0n)
    return blocked('CUMULATIVE_ALLOCATION_NEGATIVE');
   l.returned=after;
   docNet+=netCredit;docTax+=taxCredit;
   part.push({
    invoiceLineId:row.invoiceLineId,quantity:qty.toString(),
    proposedNetCreditMinor:netCredit.toString(),
    proposedVatCreditMinor:taxCredit.toString(),
    proposedCombinedCreditMinor:(netCredit+taxCredit).toString()
   });
  }
  if(docNet+docTax<=0n)return blocked('ZERO_VALUE_RETURN_NOT_ADMISSIBLE');
  creditedNet+=docNet;creditedTax+=docTax;
  const remaining=total-(creditedNet+creditedTax);
  if(remaining<0n||creditedNet>snapshotNet||creditedTax>tax)
   return blocked('ORIGINAL_REVENUE_VAT_CEILING_EXCEEDED');
  proposals.push({
   documentId:d.documentId,lines:part,
   proposedNetCreditMinor:docNet.toString(),
   proposedVatCreditMinor:docTax.toString(),
   proposedCombinedCreditMinor:(docNet+docTax).toString(),
   additionalRefundRequiredMinor:(paid>remaining?paid-remaining:0n).toString()
  });
 }
 const due=total-creditedNet-creditedTax-paid;
 return {
  ...base,status:'POLICY_REVIEW_REQUIRED',
  originalNetMinor:snapshotNet.toString(),originalTaxMinor:tax.toString(),
  originalInvoiceTotalMinor:total.toString(),
  proposedTaxCreditMinor:creditedTax.toString(),
  proposedRevenueReductionMinor:creditedNet.toString(),
  proposedTotalCreditMinor:(creditedNet+creditedTax).toString(),
  remainingRecordedDueBeforeSettlementMinor:due.toString(),
  suggestedDocuments:proposals,
  blockers:['CURRENT_G16_POSITIVE_VAT_RETURN_WRITER_NOT_COMPATIBLE',
   'RETURN_VAT_ALLOCATOR_NOT_ADOPTED_OR_STATUTORILY_VERIFIED']
 };
}
