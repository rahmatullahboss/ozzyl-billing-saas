import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedGrossMargin,type MarginInvoiceEvidence} from '../src/retail/ri06-verified-gross-margin.js';
import {
  allocateVerifiedProductMargin,summarizeVerifiedProductsOnPage,type ProductMarginInvoiceSource
} from '../src/retail/ri06-product-margin.js';

const evidence:MarginInvoiceEvidence={
  invoiceId:'invoice-a',invoiceNumber:'123',issuedAt:'2026-11-11T01:00:00Z',
  status:'POSTED',originalBilledMinor:'9000',taxMinor:'0',
  taxSnapshotTotalMinor:null,creditMinor:'2100',refundedMinor:'0',
  lineCount:2,untrackedLineCount:0,pendingDeliveryLineCount:0,
  soldLineCount:2,saleEventCount:2,saleCostEventCount:2,
  verifiedSaleCostEventCount:2,saleCostMinor:'3000',
  returnEventCount:1,returnCostEventCount:1,
  verifiedReturnCostEventCount:1,returnCostMinor:'500',
  overReturnedLineCount:0,overRecoveredLineCount:0
};
const fixture=():ProductMarginInvoiceSource=>({
  invoiceTotalMinor:'9000',invoiceDiscountMinor:'1000',invoiceTaxMinor:'0',
  invoiceReturnCreditMinor:'2100',invoiceMargin:verifiedGrossMargin(evidence),
  lines:[
    {invoiceLineId:'line-b',lineNo:2,productId:'product-b',description:'Soap',
      originalLineGrossMinor:'3000',partialReturnCreditMinor:'0',
      verifiedSaleCogsMinor:'1000',verifiedRecoveredCogsMinor:'0'},
    {invoiceLineId:'line-a',lineNo:1,productId:'product-a',description:'Shampoo',
      originalLineGrossMinor:'7000',partialReturnCreditMinor:'2100',
      verifiedSaleCogsMinor:'2000',verifiedRecoveredCogsMinor:'500'}
  ]
});
const fail=(change:Partial<ProductMarginInvoiceSource>,reason:string)=>{
  const r=allocateVerifiedProductMargin({...fixture(),...change});
  assert.equal(r.coverage,'UNKNOWN');
  if(r.coverage==='UNKNOWN'){
    assert.equal(r.reason,reason);
    assert.deepEqual(r.products,[]);
  }
};
test('G14 discount+partial return uses canonical deterministic floor/remainder and exact COGS',()=>{
  const r=allocateVerifiedProductMargin(fixture());
  assert.equal(r.coverage,'KNOWN');
  if(r.coverage!=='KNOWN')return;
  assert.deepEqual(r.products.map(x=>[x.productId,x.netRevenueMinor,
    x.netPhysicalCogsMinor,x.grossMarginMinor]),[
    ['product-a','4200','1500','2700'],
    ['product-b','2700','1000','1700']
  ]);
  assert.equal(r.products.reduce((n,p)=>n+BigInt(p.grossMarginMinor),0n),4400n);
});
test('G14 product invoices can have negative gross margin without clipping',()=>{
  const s=fixture();
  const invoiceMargin=verifiedGrossMargin({...evidence,saleCostMinor:'8000',
    returnCostMinor:'500'});
  const r=allocateVerifiedProductMargin({...s,invoiceMargin,lines:[
    {...s.lines[0],verifiedSaleCogsMinor:'5000'},
    {...s.lines[1],verifiedSaleCogsMinor:'3000'}
  ]});
  assert.equal(r.coverage,'KNOWN');
  if(r.coverage==='KNOWN')
    assert.equal(r.products.reduce((n,p)=>n+BigInt(p.grossMarginMinor),0n),-600n);
});
test('G14 grouping by immutable product ID includes multiple original invoice lines',()=>{
  const s=fixture();
  const r=allocateVerifiedProductMargin({...s,lines:s.lines.map(l=>({
    ...l,productId:'same-product'
  }))});
  assert.equal(r.coverage,'KNOWN');
  if(r.coverage==='KNOWN'){
    assert.equal(r.products.length,1);
    assert.equal(r.products[0].lineCount,2);
    assert.equal(r.products[0].grossMarginMinor,'4400');
  }
});
test('G14 exclusive tax without credits is excluded from per-product revenue',()=>{
  const s=fixture();
  const invoiceMargin=verifiedGrossMargin({...evidence,originalBilledMinor:'11500',
    taxMinor:'1500',taxSnapshotTotalMinor:'11500',creditMinor:'0',
    saleCostMinor:'3000',returnCostMinor:'0',
    returnEventCount:0,returnCostEventCount:0,verifiedReturnCostEventCount:0});
  const r=allocateVerifiedProductMargin({
    ...s,invoiceTotalMinor:'11500',invoiceDiscountMinor:'0',
    invoiceTaxMinor:'1500',invoiceReturnCreditMinor:'0',invoiceMargin,
    lines:s.lines.map(l=>({...l,partialReturnCreditMinor:'0',verifiedRecoveredCogsMinor:'0'}))
  });
  assert.equal(r.coverage,'KNOWN');
  if(r.coverage==='KNOWN'){
    assert.equal(r.products[0].netRevenueMinor,'7000');
    assert.equal(r.products[1].netRevenueMinor,'3000');
  }
});
test('G14 tax plus credited return stays UNKNOWN without immutable tax credit allocation',()=>{
  const s=fixture();
  const r=allocateVerifiedProductMargin({...s,invoiceTaxMinor:'500'});
  assert.equal(r.coverage,'UNKNOWN');
  if(r.coverage==='UNKNOWN')assert.equal(r.reason,'TAX_RETURN_ALLOCATION_UNVERIFIED');
});
test('G14 unknown source cost cannot be converted into estimated product profit',()=>{
  const s=fixture();
  const invoiceMargin=verifiedGrossMargin({...evidence,
    verifiedSaleCostEventCount:1});
  const r=allocateVerifiedProductMargin({...s,invoiceMargin});
  assert.equal(r.coverage,'UNKNOWN');
  if(r.coverage==='UNKNOWN')assert.equal(r.reason,'MISSING_SALE_COGS');
});
test('G14 historical return line-credit drift fails closed',()=>{
  const s=fixture();
  fail({lines:s.lines.map(l=>({...l,partialReturnCreditMinor:'0'}))},'LINE_CREDIT_MISMATCH');
});
test('G14 invoice discount snapshot mismatch fails closed',()=>{
  fail({invoiceDiscountMinor:'999'},'GROSS_DISCOUNT_TAX_MISMATCH');
});
test('G14 physically recovered more COGS than original line fails closed',()=>{
  const s=fixture();
  fail({lines:s.lines.map(l=>l.invoiceLineId==='line-a'
    ?{...l,verifiedRecoveredCogsMinor:'2001'}:l)},'LINE_COST_OVER_RECOVERY');
});
test('G14 mismatched invoice-level COGS or revenue never produces product totals',()=>{
  const s=fixture();
  fail({lines:s.lines.map(l=>l.invoiceLineId==='line-a'
    ?{...l,verifiedSaleCogsMinor:'1999'}:l)},'INVOICE_TOTAL_MISMATCH');
});
test('G14 unknown/duplicate identity cannot be grouped into other products',()=>{
  const s=fixture();
  fail({lines:s.lines.map(l=>({...l,invoiceLineId:'repeated'}))},'INVALID_LINE_IDENTITY');
  fail({lines:s.lines.map((l,i)=>i===0?{...l,productId:null}:l)},'INVALID_LINE_IDENTITY');
});
test('G14 line-level credited amount cannot exceed own discounted revenue',()=>{
  const s=fixture();
  fail({lines:s.lines.map(l=>l.invoiceLineId==='line-a'
    ?{...l,partialReturnCreditMinor:'3000'}
    :{...l,partialReturnCreditMinor:'-900'})},'INVALID_MINOR');
});
test('G14 no invoice lines stays UNKNOWN, not a zero-cost invoice',()=>{
  fail({lines:[]},'INVALID_LINE_SCOPE');
});
test('G14 exact BigInt 2-product aggregation stays precise beyond Number sum',()=>{
  const large='4503599627370495';
  const src:ProductMarginInvoiceSource={
    invoiceTotalMinor:'9007199254740990',invoiceDiscountMinor:'0',
    invoiceTaxMinor:'0',invoiceReturnCreditMinor:'0',
    invoiceMargin:verifiedGrossMargin({...evidence,
      originalBilledMinor:'9007199254740990',creditMinor:'0',saleCostMinor:'2',
      returnCostMinor:'0',returnEventCount:0,returnCostEventCount:0,
      verifiedReturnCostEventCount:0}),
    lines:[0,1].map(i=>({invoiceLineId:'l'+i,lineNo:i,
      productId:'p'+i,description:'Product '+i,originalLineGrossMinor:large,
      partialReturnCreditMinor:'0',verifiedSaleCogsMinor:'1',
      verifiedRecoveredCogsMinor:'0'}))
  };
  const r=allocateVerifiedProductMargin(src);
  assert.equal(r.coverage,'KNOWN');
  if(r.coverage==='KNOWN'){
    assert.equal(r.products.reduce((n,p)=>n+BigInt(p.netRevenueMinor),0n),
      9007199254740990n);
    assert.equal(r.products.reduce((n,p)=>n+BigInt(p.grossMarginMinor),0n),
      9007199254740988n);
  }
});

test('G14 product-page totals aggregate repeated product IDs without float rounding',()=>{
  const one=allocateVerifiedProductMargin(fixture());
  assert.equal(one.coverage,'KNOWN');
  if(one.coverage!=='KNOWN')return;
  const summary=summarizeVerifiedProductsOnPage([one.products,one.products],{
    netRevenueMinor:'13800',netPhysicalCogsMinor:'5000',grossMarginMinor:'8800'
  });
  assert.equal(summary.productCountOnPage,2);
  assert.equal(summary.productPreviewTruncated,false);
  assert.deepEqual(summary.productMarginsOnPage.map(p=>[
    p.productId,p.lineCount,p.netRevenueMinor,p.netPhysicalCogsMinor,p.grossMarginMinor
  ]),[
    ['product-a',2,'8400','3000','5400'],
    ['product-b',2,'5400','2000','3400']
  ]);
  assert.equal(summary.productCoverageBasis,'VERIFIED_INVOICES_CURRENT_PAGE_ONLY');
});
test('G14 page aggregator cannot silently omit known invoice or misstate margin',()=>{
  const one=allocateVerifiedProductMargin(fixture());
  assert.equal(one.coverage,'KNOWN');
  if(one.coverage!=='KNOWN')return;
  assert.throws(()=>summarizeVerifiedProductsOnPage([one.products],{
    netRevenueMinor:'6899',netPhysicalCogsMinor:'2500',grossMarginMinor:'4399'
  }),/RI06_PRODUCT_PAGE_RECONCILIATION_MISMATCH/);
  assert.throws(()=>summarizeVerifiedProductsOnPage([
    [{...one.products[0],grossMarginMinor:'0'},one.products[1]]
  ],{netRevenueMinor:'6900',netPhysicalCogsMinor:'2500',grossMarginMinor:'4400'}),
    /RI06_PRODUCT_MARGIN_MISMATCH/);
});
test('G14 product preview explicitly truncates after 50 while retaining full count',()=>{
  const many=Array.from({length:51},(_,index)=>({
    productId:'item-'+String(index).padStart(3,'0'),
    historicalLineDescription:'Product '+index,lineCount:1,
    netRevenueMinor:'1',netPhysicalCogsMinor:'0',grossMarginMinor:'1'
  }));
  const summary=summarizeVerifiedProductsOnPage([many],{
    netRevenueMinor:'51',netPhysicalCogsMinor:'0',grossMarginMinor:'51'
  });
  assert.equal(summary.productCountOnPage,51);
  assert.equal(summary.productPreviewTruncated,true);
  assert.equal(summary.productMarginsOnPage.length,50);
  assert.equal(summary.productMarginsOnPage[0].productId,'item-000');
});
test('G14 no verified products is explicitly zero known-only coverage, not period net profit',()=>{
  const summary=summarizeVerifiedProductsOnPage([],{
    netRevenueMinor:'0',netPhysicalCogsMinor:'0',grossMarginMinor:'0'
  });
  assert.equal(summary.productCountOnPage,0);
  assert.deepEqual(summary.productMarginsOnPage,[]);
  assert.equal(summary.productCoverageBasis,'VERIFIED_INVOICES_CURRENT_PAGE_ONLY');
});
