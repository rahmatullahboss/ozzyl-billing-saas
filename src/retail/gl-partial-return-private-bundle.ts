/** GL05AT-TX — validate a restricted same-snapshot SQL bundle before replay.
 * This is a pure verifier, not an API endpoint or a privilege assertion.
 * Only a trusted Owner-readonly PostgreSQL transaction may supply the bundle.
 * Neither the verifier nor the SQL candidate authorizes posting/settlement.
 */
import {assessPrivateOriginalTaxProof} from './gl-partial-original-tax-proof.js';
import {replayPartialReturnCredit,type OriginalLineWitness,
 type PartialDocumentWitness,type PartialLineWitness,
 type ReturnCreditReplayResult} from './gl-partial-return-credit-replay.js';
import type {InvoiceFinancialSource,PartialTaxReceivableReview}
 from './gl-partial-tax-receivable-review.js';
import type {PartialDocumentMoneyReview} from './gl-partial-return-document-money.js';

export type PrivatePartialBundleResult={
 mode:'GL05AT_TX_PRIVATE_BUNDLE_PAYLOAD_REPLAY_ONLY';
 status:'BLOCKED'|'REPLAYED_NOT_POSTED'|'TAX_ALLOCATION_HOLD';
 replay:ReturnCreditReplayResult|null;
 canPostJournal:false;taxAllocationMinor:null;refundSettlementVerified:false;
 blockers:readonly string[];
};
const base={mode:'GL05AT_TX_PRIVATE_BUNDLE_PAYLOAD_REPLAY_ONLY' as const,
 canPostJournal:false as const,taxAllocationMinor:null,
 refundSettlementVerified:false as const};
const block=(reason:string):PrivatePartialBundleResult=>({
 ...base,status:'BLOCKED',replay:null,blockers:[reason]
});
const keys=(object:unknown,fields:readonly string[]):object is Record<string,unknown>=>
 !!object&&typeof object==='object'&&!Array.isArray(object)&&
 Object.keys(object).sort().join('|')===[...fields].sort().join('|');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const scopeFields=['mode','shopId','invoiceId','originalTaxEvidence','invoiceLines',
 'documents','partialLines','canPostJournal','taxAllocationMinor','refundSettlementVerified'];
const originalFields=['shopId','invoiceId','invoiceLineId','lineNo','quantity','grossMinor'];
const documentFields=['shopId','invoiceId','documentId','recordedAt','creditMinor','refundMinor','recordedOnly'];
const returnFields=['shopId','invoiceId','documentId','invoiceLineId','quantity','creditMinor'];

/** The GL05AS protected tax proof, GL05AN due and GL05AI document money MUST all
 * be acquired in the SAME owner-authenticated REPEATABLE READ READ ONLY Tx.
 * This pure function is not a substitute for that transaction or authorization.
 */
export function assessPrivatePartialCreditBundle(
 shopId:string,invoiceId:string,raw:unknown,
 appSafe:InvoiceFinancialSource,due:PartialTaxReceivableReview,
 money:PartialDocumentMoneyReview
):PrivatePartialBundleResult{
 if(!uuid.test(shopId)||!uuid.test(invoiceId))return block('SHOP_OR_INVOICE_INVALID');
 if(!appSafe||typeof appSafe!=='object'||!due||typeof due!=='object'||
  !money||typeof money!=='object')
  return block('ORIGINAL_DUE_OR_MONEY_EVIDENCE_REQUIRED');
 if(!keys(raw,scopeFields)||raw.mode!=='GL05AT_PRIVATE_SNAPSHOT_BUNDLE_V1'||
  raw.shopId!==shopId||raw.invoiceId!==invoiceId||
  raw.canPostJournal!==false||raw.taxAllocationMinor!==null||
  raw.refundSettlementVerified!==false)
  return block('PRIVATE_BUNDLE_MODE_SCOPE_OR_SHAPE_INVALID');
 if(!Array.isArray(raw.invoiceLines)||raw.invoiceLines.length<1||
    raw.invoiceLines.length>100||
    !raw.invoiceLines.every((v:unknown)=>keys(v,originalFields))||
    !Array.isArray(raw.documents)||raw.documents.length<1||
    raw.documents.length>50||
    !raw.documents.every((v:unknown)=>keys(v,documentFields))||
    !Array.isArray(raw.partialLines)||raw.partialLines.length<1||
    raw.partialLines.length>500||
    !raw.partialLines.every((v:unknown)=>keys(v,returnFields)))
  return block('PRIVATE_BUNDLE_LINE_DOCUMENT_COVERAGE_INVALID');
 const original=assessPrivateOriginalTaxProof(
  shopId,invoiceId,appSafe,raw.originalTaxEvidence);
 if(original.status!=='MATCHED_NOT_ALLOCATED')
  return block('PRIVATE_ORIGINAL_TAX_PROOF_UNVERIFIED');
 const replay=replayPartialReturnCredit({
  shopId,invoiceId,originalTax:original,due,money,
  invoiceLines:raw.invoiceLines as OriginalLineWitness[],
  documents:raw.documents as PartialDocumentWitness[],
  partialLines:raw.partialLines as PartialLineWitness[]
 });
 if(replay.status==='BLOCKED')
  return {...base,status:'BLOCKED',replay:null,blockers:replay.blockers};
 return {...base,
  status:replay.status==='TAXED_RETURN_SPLIT_NOT_SUPPORTED'?
   'TAX_ALLOCATION_HOLD':'REPLAYED_NOT_POSTED',
  replay,blockers:replay.blockers
 };
}
