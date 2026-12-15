import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPrivateOriginalTaxProof} from '../src/retail/gl-partial-original-tax-proof.js';
import {previewG16VatReturnAllocation,type VatAllocationPreviewInput}
 from '../src/retail/gl-partial-vat-allocation-preview.js';
import type {InvoiceFinancialSource}
 from '../src/retail/gl-partial-tax-receivable-review.js';

const shop='44444444-4444-4444-8444-444444444444';
const inv='55555555-5555-4555-8555-555555555555';
const l1='11111111-1111-4111-8111-111111111111';
const l2='22222222-2222-4222-8222-222222222222';
const d1='33333333-3333-4333-8333-333333333333';
const d2='77777777-7777-4777-8777-777777777777';
const d3='99999999-9999-4999-8999-999999999999';
function make(opts:{discount?:string;net?:string;tax?:string;rate?:string;
 lines?:readonly {id:string;gross:string;qty:string;no:string}[];
 paid?:string}={}):VatAllocationPreviewInput{
 const discount=opts.discount??'10',net=opts.net??'790',
  tax=opts.tax??'79',rate=opts.rate??'1000',paid=opts.paid??'200';
 const lines=opts.lines??[
  {id:l1,gross:'401',qty:'2',no:'1'},
  {id:l2,gross:'399',qty:'2',no:'2'}
 ];
 const gross=lines.reduce((v,l)=>v+BigInt(l.gross),0n).toString();
 const total=(BigInt(net)+BigInt(tax)).toString();
 const app:InvoiceFinancialSource={
  invoiceTotalMinor:total,invoicePaidMinor:paid,invoiceDiscountMinor:discount,
  lineGrossMinor:gross,lineCount:String(lines.length),
  taxSnapshotCount:null,taxSubtotalMinor:null,taxMinor:null,
  taxTotalMinor:null,taxRateBps:null,taxPolicyVersion:null,
  taxCalculationMode:null
 };
 const originalTax=assessPrivateOriginalTaxProof(shop,inv,app,{
  shopId:shop,invoiceId:inv,invoiceTotalMinor:total,invoicePaidMinor:paid,
  invoiceDiscountMinor:discount,lineGrossMinor:gross,lineCount:String(lines.length),
  taxSnapshotCount:'1',taxSubtotalMinor:net,taxMinor:tax,taxTotalMinor:total,
  taxRateBps:rate,taxPolicyVersion:'3',taxCalculationMode:'EXCLUSIVE'
 });
 assert.equal(originalTax.status,'MATCHED_NOT_ALLOCATED');
 return {shopId:shop,invoiceId:inv,originalTax,
  invoiceLines:lines.map(l=>({
   shopId:shop,invoiceId:inv,invoiceLineId:l.id,
   quantity:l.qty,grossMinor:l.gross,lineNo:l.no
  })),
  proposedDocuments:[
   {documentId:d1,lines:lines.map(l=>({invoiceLineId:l.id,quantity:'1'}))},
   {documentId:d2,lines:lines.map(l=>({invoiceLineId:l.id,quantity:'1'}))}
  ]
 };
}
const run=(x:VatAllocationPreviewInput)=>previewG16VatReturnAllocation(x);
const deny=(name:string,x:VatAllocationPreviewInput)=>{
 const r=run(x);assert.equal(r.status,'BLOCKED',name);
 assert.equal(r.proposedTaxCreditMinor,null,name);
 assert.deepEqual([r.taxAllocationMinor,r.taxAllocationApproved,
  r.taxAdjustmentPosted,r.canPostJournal],[null,false,false,false],name);
 assert.ok(r.blockers.length>0,name);
};
test('GL05AT-ZV original discounted VAT proposal preserves line residual and invoice ceilings',()=>{
 const r=run(make());
 assert.equal(r.status,'POLICY_REVIEW_REQUIRED');
 assert.deepEqual(r.suggestedDocuments.map(d=>[
  d.proposedNetCreditMinor,d.proposedVatCreditMinor,
  d.proposedCombinedCreditMinor,d.additionalRefundRequiredMinor
 ]),[['394','39','433','0'],['396','40','436','200']]);
 assert.deepEqual(r.suggestedDocuments[0].lines.map(x=>[
  x.proposedNetCreditMinor,x.proposedVatCreditMinor
 ]),[['197','19'],['197','20']]);
 assert.equal(r.proposedRevenueReductionMinor,'790');
 assert.equal(r.proposedTaxCreditMinor,'79');
 assert.equal(r.proposedTotalCreditMinor,'869');
 assert.equal(r.remainingRecordedDueBeforeSettlementMinor,'-200');
 assert.equal(r.canPostJournal,false);
 assert.equal(r.independentSettlementVerified,false);
 assert.equal(r.taxAllocationMinor,null);
 assert.deepEqual(r.blockers,[
  'CURRENT_G16_POSITIVE_VAT_RETURN_WRITER_NOT_COMPATIBLE',
  'RETURN_VAT_ALLOCATOR_NOT_ADOPTED_OR_STATUTORILY_VERIFIED'
 ]);
});
test('GL05AT-ZV zero-discount and first/last unit rounding full-tax preservation',()=>{
 const x=make({discount:'0',net:'800',tax:'80',paid:'0'});
 const r=run(x);
 assert.equal(r.status,'POLICY_REVIEW_REQUIRED');
 assert.deepEqual(r.suggestedDocuments.map(d=>d.proposedCombinedCreditMinor),
  ['439','441']);
 assert.equal(r.proposedTotalCreditMinor,'880');
 assert.equal(r.proposedTaxCreditMinor,'80');
 const y=make({discount:'0',net:'1001',tax:'100',paid:'0',
  lines:[{id:l1,gross:'1001',qty:'3',no:'1'}]});
 y.proposedDocuments=[
  {documentId:d1,lines:[{invoiceLineId:l1,quantity:'1'}]},
  {documentId:d2,lines:[{invoiceLineId:l1,quantity:'1'}]},
  {documentId:d3,lines:[{invoiceLineId:l1,quantity:'1'}]}
 ];
 const r2=run(y);
 assert.equal(r2.status,'POLICY_REVIEW_REQUIRED');
 assert.deepEqual(r2.suggestedDocuments.map(d=>[
  d.proposedNetCreditMinor,d.proposedVatCreditMinor,
  d.proposedCombinedCreditMinor
 ]),[['333','33','366'],['334','33','367'],['334','34','368']]);
 assert.equal(r2.proposedTotalCreditMinor,'1101');
 assert.equal(r2.proposedTaxCreditMinor,'100');
});
test('GL05AT-ZV malformed tenant, proof, duplicated source or over-return fail closed',()=>{
 const x=make();
 deny('foreign shop',{...x,shopId:'66666666-6666-4666-8666-666666666666'});
 deny('foreign invoice',{...x,invoiceId:'88888888-8888-4888-8888-888888888888'});
 deny('forged owner status',{...x,originalTax:{...x.originalTax,status:'BLOCKED'}});
 deny('duplicated line',{...x,invoiceLines:[x.invoiceLines[0],x.invoiceLines[0]]});
 deny('unknown line order',{...x,invoiceLines:[{...x.invoiceLines[0],lineNo:'BAD'},x.invoiceLines[1]]});
 deny('gross tampered',{...x,invoiceLines:[{...x.invoiceLines[0],grossMinor:'402'},x.invoiceLines[1]]});
 deny('duplicate document',{...x,proposedDocuments:[x.proposedDocuments[0],x.proposedDocuments[0]]});
 deny('duplicate doc line',{...x,proposedDocuments:[{documentId:d1,lines:[
  {invoiceLineId:l1,quantity:'1'},{invoiceLineId:l1,quantity:'1'}]}]});
 deny('foreign line',{...x,proposedDocuments:[{documentId:d1,lines:[
  {invoiceLineId:'66666666-6666-4666-8666-666666666666',quantity:'1'}]}]});
 deny('excess quantity',{...x,proposedDocuments:[{documentId:d1,lines:[
  {invoiceLineId:l1,quantity:'3'}]}]});
 deny('third return exceeds stock',{...x,proposedDocuments:[
  ...x.proposedDocuments,{documentId:d3,lines:[{invoiceLineId:l1,quantity:'1'}]}
 ]});
 deny('source lacks private status',{...x,originalTax:{...x.originalTax,
  canPostJournal:true as false}});
});
test('GL05AT-ZV zero-VAT snapshot not applicable, never gives tax posting',()=>{
 const x=make({discount:'0',net:'800',tax:'0',rate:'0'});
 const r=run(x);
 assert.equal(r.status,'TAX_NOT_APPLICABLE');
 assert.equal(r.taxAllocationMinor,null);
 assert.equal(r.canPostJournal,false);
 assert.deepEqual(r.suggestedDocuments,[]);
});
test('GL05AT-ZV no tax allocation from inconsistent original snapshot',()=>{
 const x=make();
 deny('policy value changed',{...x,originalTax:{...x.originalTax,
  financialSource:{...x.originalTax.financialSource!,taxRateBps:'1100'}}});
 deny('missing original source',{...x,originalTax:{...x.originalTax,
  financialSource:null}});
 deny('changed tax value',{...x,originalTax:{...x.originalTax,
  originalTaxMinor:'80'}});
});
