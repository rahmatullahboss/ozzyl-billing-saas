import test from 'node:test';
import assert from 'node:assert/strict';
import {previewVatPartialFinancePair,type VatFinancePairInput}
  from '../src/retail/gl-vat-partial-finance-pair-preview.js';

const shop='44444444-4444-4444-8444-444444444444';
const invoice='55555555-5555-4555-8555-555555555555';
const doc='33333333-3333-4333-8333-333333333333';
const line='11111111-1111-4111-8111-111111111111';
const digest=(ch:string)=>ch.repeat(64);
function sample():VatFinancePairInput{
  const account=(id:string,kind:'ASSET'|'REVENUE'|'LIABILITY'|'EXPENSE')=>({
    shopId:shop,id,code:id.slice(0,8),name:kind,kind,active:true,revision:'1'
  });
  return {
    shopId:shop,invoiceId:invoice,documentId:doc,effectiveDay:'2026-12-16',
    original:{
      invoiceNetMinor:'200',invoiceVatMinor:'20',invoiceTotalMinor:'220',
      originalBookedCogsMinor:'80',
      paidMinor:'0',invoiceJournalReceiptDigest:digest('a'),
      cogsJournalReceiptDigest:digest('b'),taxSnapshotDigest:digest('c')
    },
    prior:{
      revenueReducedMinor:'0',vatReducedMinor:'0',restoredCostMinor:'0',
      financialReceiptsDigest:null
    },
    document:{
      signedCreditMinor:'110',recordedRefundMinor:'0',
      allocationSourceDigest:digest('d'),physicalReturnSourceDigest:digest('e'),
      restoredCostMinor:'40',allocations:[{
        shopId:shop,invoiceId:invoice,documentId:doc,invoiceLineId:line,
        netCreditMinor:'100',vatCreditMinor:'10',totalCreditMinor:'110',
        originalTaxSnapshotDigest:digest('c')
      }]
    },
    accounts:{
      receivable:account('10000000-0000-4000-8000-000000000000','ASSET'),
      revenue:account('20000000-0000-4000-8000-000000000000','REVENUE'),
      taxLiability:account('30000000-0000-4000-8000-000000000000','LIABILITY'),
      inventoryAsset:account('40000000-0000-4000-8000-000000000000','ASSET'),
      cogs:account('50000000-0000-4000-8000-000000000000','EXPENSE')
    }
  };
}
const block=(mutate:(v:VatFinancePairInput)=>void,reason:string)=>{
  const v=sample();mutate(v);
  const x=previewVatPartialFinancePair(v);
  assert.equal(x.status,'BLOCKED',reason);
  assert.equal(x.proposals.length,0,reason);
  assert.equal(x.canPostJournal,false,reason);
};
test('GL05AT-ZZ balances exact Revenue + VAT + AR and physical COGS pair without posting',()=>{
  const x=previewVatPartialFinancePair(sample());
  assert.equal(x.status,'REVIEW_ONLY');
  assert.deepEqual([
    x.previewRevenueDebitMinor,x.previewTaxLiabilityDebitMinor,
    x.previewReceivableCreditMinor,x.previewInventoryAssetDebitMinor,
    x.previewCogsCreditMinor
  ],['100','10','110','40','40']);
  assert.deepEqual(x.proposals[0].lines.map(y=>[y.lineId,y.side,y.amountMinor]),[
    ['revenue-reduction','DEBIT','100'],
    ['vat-liability-reduction','DEBIT','10'],
    ['receivable-credit','CREDIT','110']
  ]);
  assert.deepEqual(x.proposals[1].lines.map(y=>[y.lineId,y.side,y.amountMinor]),[
    ['inventory-restored','DEBIT','40'],['cogs-reversed','CREDIT','40']
  ]);
  assert.equal(x.proposalDigests.length,2);
  assert.deepEqual([x.canPostJournal,x.statutoryVatPolicyApproved,
    x.independentRefundSettlementVerified,x.sourceRevalidatedInPostgres],
    [false,false,false,false]);
});
test('GL05AT-ZZ multi-line original-discount VAT sums 433+436, order-independent',()=>{
  const v=sample();
  v.original.invoiceNetMinor='790';v.original.invoiceVatMinor='79';
  v.original.invoiceTotalMinor='869';
  v.document.signedCreditMinor='869';v.document.restoredCostMinor='80';
  v.document.allocations=[
    {...v.document.allocations[0],
      netCreditMinor:'394',vatCreditMinor:'39',totalCreditMinor:'433'},
    {...v.document.allocations[0],
      invoiceLineId:'22222222-2222-4222-8222-222222222222',
      netCreditMinor:'396',vatCreditMinor:'40',totalCreditMinor:'436'}
  ];
  const a=previewVatPartialFinancePair(v);
  assert.equal(a.status,'REVIEW_ONLY');
  assert.deepEqual([a.previewRevenueDebitMinor,a.previewTaxLiabilityDebitMinor,
    a.previewReceivableCreditMinor],['790','79','869']);
  v.document.allocations=[...v.document.allocations].reverse();
  const b=previewVatPartialFinancePair(v);
  assert.deepEqual(a.proposalDigests,b.proposalDigests);
  assert.equal(b.canPostJournal,false);
});
test('GL05AT-ZZ identical preview is deterministic; changed signed source changes digest',()=>{
  const one=previewVatPartialFinancePair(sample()),two=previewVatPartialFinancePair(sample());
  assert.deepEqual(one.proposalDigests,two.proposalDigests);
  const changed=sample();
  changed.document.physicalReturnSourceDigest=digest('f');
  assert.notDeepEqual(previewVatPartialFinancePair(changed).proposalDigests,one.proposalDigests);
});
test('GL05AT-ZZ second return under original Revenue/VAT ceilings is review-only',()=>{
  const v=sample();
  v.prior={
    revenueReducedMinor:'100',vatReducedMinor:'10',restoredCostMinor:'40',
    financialReceiptsDigest:digest('f')
  };
  const x=previewVatPartialFinancePair(v);
  assert.equal(x.status,'REVIEW_ONLY');
  assert.equal(x.previewTaxLiabilityDebitMinor,'10');
  assert.equal(x.canPostJournal,false);
  v.prior.vatReducedMinor='11';
  assert.equal(previewVatPartialFinancePair(v).status,'BLOCKED');
});
test('GL05AT-ZZ forged signed VAT, wrong tenant, duplicate evidence, refund and paid source denied',()=>{
  block(v=>{v.document.allocations[0].vatCreditMinor='11';},'forged signed VAT');
  block(v=>{v.document.allocations[0].shopId='88888888-8888-4888-8888-888888888888';},'cross shop');
  block(v=>{v.document.allocations=[...v.document.allocations,{...v.document.allocations[0]}];},'duplicate line');
  block(v=>{v.document.recordedRefundMinor='1';},'refund remains unsupported');
  block(v=>{v.original.paidMinor='1';},'paid original requires separate source ledger');
  block(v=>{v.document.allocations[0].originalTaxSnapshotDigest=digest('f');},'tax mismatch');
});
test('GL05AT-ZZ stale chart and missing physical/financial evidence denied',()=>{
  block(v=>{v.accounts.taxLiability.kind='REVENUE';},'tax is liability');
  block(v=>{v.accounts.cogs.revision='0';},'stale chart revision');
  block(v=>{v.accounts.cogs.id=v.accounts.inventoryAsset.id;},'same account');
  block(v=>{v.document.physicalReturnSourceDigest='invalid';},'missing physical digest');
  block(v=>{v.document.restoredCostMinor='0';},'no verified returned cost');
  block(v=>{v.document.restoredCostMinor='81';},'cost exceeds booked original');
  block(v=>{v.prior.revenueReducedMinor='5';},'unmatched prior ledger chain');
  block(v=>{v.effectiveDay='2026-02-30';},'invalid accounting day');
});
test('GL05AT-ZZ original/return amount ceilings and overflow blocked',()=>{
  block(v=>{v.original.invoiceTotalMinor='219';},'original net plus VAT mismatch');
  block(v=>{v.original.invoiceNetMinor='9007199254740992';},'unsafe integer');
  block(v=>{v.document.signedCreditMinor='111';},'doc header mismatch');
  block(v=>{v.prior.revenueReducedMinor='200';v.prior.vatReducedMinor='20';
    v.prior.restoredCostMinor='40';v.prior.financialReceiptsDigest=digest('f');},
    'credit exceeds original');
});
