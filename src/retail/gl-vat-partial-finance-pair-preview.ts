/** GL05AT-ZZ: original-VAT G16 Partial Return financial *proposal*.
 * Source digest and line amounts here are inputs to review, NOT an independently
 * revalidated PostgreSQL record. This code MUST NEVER grant posting authority.
 * Existing ZR zero-tax and ZX VAT stock writers are unchanged.
 */
import {createHash} from 'node:crypto';
import {checkJournalProposal,type JournalAccount,type JournalProposal}
  from './gl-journal-proposal.js';

export type VatSignedAllocationWitness={
  shopId:string;invoiceId:string;documentId:string;invoiceLineId:string;
  netCreditMinor:string;vatCreditMinor:string;totalCreditMinor:string;
  originalTaxSnapshotDigest:string;
};
export type VatFinanceAccountSlots={
  receivable:JournalAccount;revenue:JournalAccount;taxLiability:JournalAccount;
  inventoryAsset:JournalAccount;cogs:JournalAccount;
};
export type VatFinancePairInput={
  shopId:string;invoiceId:string;documentId:string;effectiveDay:string;
  original:{
    invoiceNetMinor:string;invoiceVatMinor:string;invoiceTotalMinor:string;
    originalBookedCogsMinor:string;paidMinor:string;invoiceJournalReceiptDigest:string;
    cogsJournalReceiptDigest:string;taxSnapshotDigest:string;
  };
  prior:{
    revenueReducedMinor:string;vatReducedMinor:string;
    restoredCostMinor:string;financialReceiptsDigest:string|null;
  };
  document:{
    signedCreditMinor:string;recordedRefundMinor:string;
    allocationSourceDigest:string;physicalReturnSourceDigest:string;
    restoredCostMinor:string;allocations:readonly VatSignedAllocationWitness[];
  };
  accounts:VatFinanceAccountSlots;
};
export type VatFinancePairResult={
  mode:'GL05AT_ZZ_VAT_FINANCE_REVIEW_ONLY';
  status:'BLOCKED'|'REVIEW_ONLY';
  blockers:readonly string[];
  previewRevenueDebitMinor:string|null;previewTaxLiabilityDebitMinor:string|null;
  previewReceivableCreditMinor:string|null;
  previewInventoryAssetDebitMinor:string|null;previewCogsCreditMinor:string|null;
  proposals:readonly JournalProposal[];
  proposalDigests:readonly string[];
  canPostJournal:false;statutoryVatPolicyApproved:false;
  independentRefundSettlementVerified:false;sourceRevalidatedInPostgres:false;
};
const MAX=9007199254740991n;
const uuid=(v:unknown):v is string=>
  typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const amount=(v:unknown):bigint|null=>
  typeof v==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(v)&&BigInt(v)<=MAX?BigInt(v):null;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const empty=(blockers:string[]):VatFinancePairResult=>({
  mode:'GL05AT_ZZ_VAT_FINANCE_REVIEW_ONLY',status:'BLOCKED',blockers,
  previewRevenueDebitMinor:null,previewTaxLiabilityDebitMinor:null,
  previewReceivableCreditMinor:null,previewInventoryAssetDebitMinor:null,
  previewCogsCreditMinor:null,proposals:[],proposalDigests:[],
  canPostJournal:false,statutoryVatPolicyApproved:false,
  independentRefundSettlementVerified:false,sourceRevalidatedInPostgres:false
});
/**
 * Prepare a pair of mathematically balanced journal proposals from explicitly
 * supplied witnesses. Does not query, authenticate, lock, approve, or write.
 * The PRIVATE journal writer must independently establish every input under
 * one PostgreSQL transaction, match existing journals/audits, enforce fiscal
 * policy and account period, and atomically post (or post nothing).
 *
 * Scope: originally UNPAID, fully RESTOCKED, recorded-only, no refund,
 * positive EXCLUSIVE VAT, simple PCS. Prior totals are review hints, not
 * authoritative journal readback, so this result is NEVER posting authority.
 */
export function previewVatPartialFinancePair(input:VatFinancePairInput):VatFinancePairResult{
  if(!input||!uuid(input.shopId)||!uuid(input.invoiceId)||!uuid(input.documentId))
    return empty(['INVALID_TENANT_INVOICE_OR_DOCUMENT']);
  const {shopId,invoiceId,documentId,original,prior,document,accounts}=input;
  if(!original||!prior||!document||!accounts||
    !sha(original.invoiceJournalReceiptDigest)||
    !sha(original.cogsJournalReceiptDigest)||
    !sha(original.taxSnapshotDigest)||
    !sha(document.allocationSourceDigest)||
    !sha(document.physicalReturnSourceDigest))
    return empty(['MISSING_OR_INVALID_IMMUTABLE_SOURCE_DIGEST']);
  const originalNet=amount(original.invoiceNetMinor),
    originalVat=amount(original.invoiceVatMinor),
    originalTotal=amount(original.invoiceTotalMinor),
    bookedCost=amount(original.originalBookedCogsMinor),paid=amount(original.paidMinor),
    priorRevenue=amount(prior.revenueReducedMinor),
    priorVat=amount(prior.vatReducedMinor),
    priorCogs=amount(prior.restoredCostMinor),
    credit=amount(document.signedCreditMinor),
    refund=amount(document.recordedRefundMinor),
    restoredCost=amount(document.restoredCostMinor);
  if([originalNet,originalVat,originalTotal,bookedCost,paid,priorRevenue,priorVat,priorCogs,
    credit,refund,restoredCost].some(v=>v===null))
    return empty(['INVALID_MONEY_SOURCE']);
  const net=originalNet!,tax=originalVat!,total=originalTotal!,
    oldNet=priorRevenue!,oldTax=priorVat!,oldCost=priorCogs!,
    currentCredit=credit!,cost=restoredCost!;
  if(net===0n||tax===0n||total!==net+tax||total>MAX||
    paid!==0n||refund!==0n||currentCredit===0n||cost===0n||
    oldNet>net||oldTax>tax||oldNet+oldTax+currentCredit>total||
    oldCost+cost>bookedCost!||bookedCost===0n)
    return empty(['ORIGINAL_VAT_OR_REFUND_FREE_CEILING_INVALID']);
  // Source-only: prior receipts must be absent when no previous credit, and
  // present as a digest otherwise. They are NOT verified by this function.
  if((oldNet+oldTax===0n)!==(prior.financialReceiptsDigest===null)||
    (oldNet+oldTax>0n&&!sha(prior.financialReceiptsDigest))||
    (oldCost===0n)!==(oldNet+oldTax===0n))
    return empty(['PRIOR_FINANCIAL_RECEIPT_CHAIN_INCOMPLETE']);
  if(!Array.isArray(document.allocations)||document.allocations.length<1||
    document.allocations.length>50)
    return empty(['RETURN_ALLOCATIONS_OUT_OF_BOUNDS']);
  let netCredit=0n,vatCredit=0n;
  const lines=new Set<string>();
  const signed: [string,string,string,string][]=[];
  for(const a of document.allocations){
    if(!a||a.shopId!==shopId||a.invoiceId!==invoiceId||
      a.documentId!==documentId||!uuid(a.invoiceLineId)||
      lines.has(a.invoiceLineId)||
      a.originalTaxSnapshotDigest!==original.taxSnapshotDigest)
      return empty(['SIGNED_ALLOCATION_IDENTITY_OR_TAX_SOURCE_CONFLICT']);
    lines.add(a.invoiceLineId);
    const n=amount(a.netCreditMinor),v=amount(a.vatCreditMinor),
      t=amount(a.totalCreditMinor);
    if(n===null||v===null||t===null||t===0n||n+v!==t)
      return empty(['SIGNED_NET_VAT_TOTAL_MISMATCH']);
    netCredit+=n;vatCredit+=v;
    if(netCredit>MAX||vatCredit>MAX)
      return empty(['SIGNED_ALLOCATION_OVERFLOW']);
    signed.push([a.invoiceLineId,n.toString(),v.toString(),t.toString()]);
  }
  if(netCredit+vatCredit!==currentCredit||netCredit===0n||vatCredit===0n||
    oldNet+netCredit>net||oldTax+vatCredit>tax)
    return empty(['SIGNED_ALLOCATION_OR_ORIGINAL_CEILING_CONFLICT']);
  const slots=[
    ['receivable','ASSET'],['revenue','REVENUE'],['taxLiability','LIABILITY'],
    ['inventoryAsset','ASSET'],['cogs','EXPENSE']
  ] as const;
  const ids=new Set<string>();
  for(const [name,kind] of slots){
    const a=accounts[name];
    if(!a||a.shopId!==shopId||a.kind!==kind||!a.active||!uuid(a.id)||
      ids.has(a.id)||!/^[1-9][0-9]{0,15}$/.test(a.revision))
      return empty(['CHART_ACCOUNT_KIND_TENANT_OR_REVISION_INVALID']);
    ids.add(a.id);
  }
  const ordered=[...signed].sort((a,b)=>a[0].localeCompare(b[0]));
  const basis=['GL05AT_ZZ_VAT_PAIR_PROPOSAL_V1',shopId,invoiceId,documentId,
    original.invoiceJournalReceiptDigest,original.cogsJournalReceiptDigest,
    original.taxSnapshotDigest,document.allocationSourceDigest,
    document.physicalReturnSourceDigest,prior.financialReceiptsDigest,
    originalNet?.toString(),originalVat?.toString(),bookedCost?.toString(),currentCredit.toString(),
    oldNet.toString(),oldTax.toString(),oldCost.toString(),cost.toString(),ordered];
  const sourceDigest=hash(basis);
  const sourceId=invoiceId+':'+documentId;
  const line=(id:string,key:keyof VatFinanceAccountSlots,
    side:'DEBIT'|'CREDIT',minor:bigint)=>({
    lineId:id,accountId:accounts[key].id,
    accountRevision:accounts[key].revision,side,amountMinor:minor.toString()
  });
  const revenue:JournalProposal={
    shopId,effectiveDay:input.effectiveDay,
    sourceKind:'TRACKED_VAT_PARTIAL_FINANCE_PREVIEW',sourceId,
    sourceDigest:hash([sourceDigest,'REVENUE_TAX_AR']),
    lines:[
      line('revenue-reduction','revenue','DEBIT',netCredit),
      line('vat-liability-reduction','taxLiability','DEBIT',vatCredit),
      line('receivable-credit','receivable','CREDIT',currentCredit)
    ]
  };
  const cogs:JournalProposal={
    shopId,effectiveDay:input.effectiveDay,
    sourceKind:'TRACKED_VAT_PARTIAL_COGS_PREVIEW',sourceId,
    sourceDigest:hash([sourceDigest,'RESTOCK_COGS']),
    lines:[
      line('inventory-restored','inventoryAsset','DEBIT',cost),
      line('cogs-reversed','cogs','CREDIT',cost)
    ]
  };
  const a=checkJournalProposal(revenue,Object.values(accounts));
  const b=checkJournalProposal(cogs,Object.values(accounts));
  if(!a.valid||!b.valid||!a.proposalDigest||!b.proposalDigest)
    return empty(['PAIR_JOURNAL_CHECK_FAILED',...a.blockers,...b.blockers]);
  return {
    mode:'GL05AT_ZZ_VAT_FINANCE_REVIEW_ONLY',status:'REVIEW_ONLY',
    blockers:['STATUTORY_VAT_CORRECTION_POLICY_NOT_ADOPTED',
      'SIGNED_SOURCE_AND_PRIOR_JOURNALS_NOT_REVERIFIED_IN_PG18',
      'NO_PRIVATE_ATOMIC_POSTER_OR_FISCAL_PERIOD_ADMISSION'],
    previewRevenueDebitMinor:netCredit.toString(),
    previewTaxLiabilityDebitMinor:vatCredit.toString(),
    previewReceivableCreditMinor:currentCredit.toString(),
    previewInventoryAssetDebitMinor:cost.toString(),
    previewCogsCreditMinor:cost.toString(),
    proposals:[revenue,cogs],proposalDigests:[a.proposalDigest,b.proposalDigest],
    canPostJournal:false,statutoryVatPolicyApproved:false,
    independentRefundSettlementVerified:false,sourceRevalidatedInPostgres:false
  };
}
