import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {loadVerifiedMarginPage} from '../src/retail/ri06-verified-margin-service.js';

/**
 * A bounded query adapter, not a substitute for the required disposable
 * PostgreSQL/RLS/restore acceptance. Keeps per-line cost reconciliation under
 * direct service regression in addition to the pure BigInt calculation.
 */
function transactionFor(returnCostMinor:string,options:{badCredit?:boolean;wrongProduct?:boolean;sourceInvalid?:boolean}={}):PoolClient{
  const provenance=[{kind:'VERIFIED_RECEIPT',referenceId:'receipt-1',sourceVersion:'v1'}];
  const event=(id:string,line:string,kind:'SALE'|'RETURN',delta:string,cost:string)=>({
    id,invoice_line_id:line,kind,delta_pieces:delta,evidence_id:'evidence-'+id,
    cost_minor:cost,unknown_reason:null,source_evidence:provenance,
    source_verified:options.sourceInvalid&&id==='sale-a'?false:true,
    movement_product_id:line==='line-a'?'product-a':'product-b',
    evidence_product_id:options.wrongProduct?'foreign-product':(line==='line-a'?'product-a':'product-b'),
    evidence_line_id:line
  });
  const responses=[
    [{n:'1'}],
    [{
      id:'invoice-1',invoice_no:'1001',created_at:'2026-11-11T01:00:00.000Z',
      status:'POSTED',original_minor:'10000',discount_minor:'0',tax_minor:'0',
      tax_total_minor:null,credit_minor:'1000',refunded_minor:'0'
    }],
    [
      {invoice_id:'invoice-1',id:'line-a',line_no:1,product_id:'product-a',description:'Shampoo',
        original_line_gross_minor:'7000',partial_credit_minor:options.badCredit?'999':'1000',
        tracked:true,pending:false,quantity:'1',unit_code:'PCS'},
      {invoice_id:'invoice-1',id:'line-b',line_no:2,product_id:'product-b',description:'Soap',
        original_line_gross_minor:'3000',partial_credit_minor:'0',
        tracked:true,pending:false,quantity:'1',unit_code:'PCS'}
    ],
    [
      event('sale-a','line-a','SALE','-1','100'),
      event('sale-b','line-b','SALE','-1','200'),
      event('return-a','line-a','RETURN','1',returnCostMinor)
    ]
  ];
  let next=0;
  return {
    query:async()=>{
      const rows=responses[next++];
      if(!rows)throw Error('UNEXPECTED_QUERY');
      return {rows,rowCount:rows.length};
    }
  } as unknown as PoolClient;
}
test('RI06 service rejects cross-line over-recovery despite healthy invoice totals',async()=>{
  // Sale COGS A=100, B=200; return A=150. Aggregate 150 <= 300 must not pass.
  const report=await loadVerifiedMarginPage(transactionFor('150'),'shop-a',30,1,20);
  assert.equal(report.totalInvoices,'1');
  assert.equal(report.verifiedInvoicesOnPage,0);
  assert.equal(report.unknownInvoicesOnPage,1);
  assert.equal(report.invoices[0].coverage,'INVALID_FINANCIAL_EVIDENCE');
  assert.equal(report.invoices[0].grossMarginMinor,null);
  assert.equal(report.invoices[0].netProfitMinor,null);
  assert.equal(report.unknownReasonsOnPage.INVALID_FINANCIAL_EVIDENCE,1);
  assert.equal(report.reportWindowBasis,'INVOICE_ISSUED_AT_DHAKA_DAY');
  assert.equal(report.returnBasis,'LIFETIME_RECORDED_AS_OF_SNAPSHOT');
  assert.equal(report.collectionIncluded,false);
  assert.equal(report.fullPageGrossMarginMinor,null);
  assert.equal(report.verifiedOnlyTotalsOnPage.grossMarginMinor,'0');
});
test('RI06 service preserves exact margin when each line recovers at most its own COGS',async()=>{
  const report=await loadVerifiedMarginPage(transactionFor('100'),'shop-a',90,1,20);
  assert.equal(report.verifiedInvoicesOnPage,1);
  assert.equal(report.invoices[0].coverage,'KNOWN');
  assert.equal(report.invoices[0].netRevenueMinor,'9000');
  assert.equal(report.invoices[0].netPhysicalCogsMinor,'200');
  assert.equal(report.invoices[0].grossMarginMinor,'8800');
  assert.equal(report.verifiedOnlyTotalsOnPage.netRevenueMinor,'9000');
  assert.equal(report.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor,'200');
  assert.equal(report.verifiedOnlyTotalsOnPage.grossMarginMinor,'8800');
  assert.equal(report.fullPageGrossMarginMinor,'8800');
  assert.deepEqual(report.unknownReasonsOnPage,{});
  assert.equal(report.productCountOnPage,2);
  assert.equal(report.productPreviewTruncated,false);
  assert.equal(report.productCoverageBasis,'VERIFIED_INVOICES_CURRENT_PAGE_ONLY');
  assert.deepEqual(report.productMarginsOnPage.map(p=>[
    p.productId,p.netRevenueMinor,p.netPhysicalCogsMinor,p.grossMarginMinor
  ]),[
    ['product-a','6000','0','6000'],
    ['product-b','3000','200','2800']
  ]);
});
test('RI06 rejects one false original purchase source even when the other SALE events remain verified',async()=>{
 const report=await loadVerifiedMarginPage(transactionFor('100',{sourceInvalid:true}),'shop-a',30,1,20);
 assert.equal(report.verifiedInvoicesOnPage,0);
 assert.equal(report.unknownInvoicesOnPage,1);
 assert.notEqual(report.invoices[0].coverage,'KNOWN');
 assert.equal(report.invoices[0].grossMarginMinor,null);
 assert.equal(report.fullPageGrossMarginMinor,null);
});
test('RI06 service enforces bounded page and supported 30/60/90 windows before SQL',async()=>{
  await assert.rejects(()=>loadVerifiedMarginPage(transactionFor('100'),'shop-a',31,1,20),/RI06_INVALID_WINDOW/);
  await assert.rejects(()=>loadVerifiedMarginPage(transactionFor('100'),'shop-a',30,0,20),/RI06_INVALID_PAGINATION/);
  await assert.rejects(()=>loadVerifiedMarginPage(transactionFor('100'),'shop-a',90,1,26),/RI06_INVALID_PAGINATION/);
});

test('G14 invalid per-line discount/return credit invalidates original invoice margin',async()=>{
  const report=await loadVerifiedMarginPage(transactionFor('100',{badCredit:true}),
    'shop-a',30,1,20);
  assert.equal(report.invoices[0].coverage,'INVALID_FINANCIAL_EVIDENCE');
  assert.equal(report.invoices[0].grossMarginMinor,null);
  assert.equal(report.productMarginsOnPage.length,0);
  assert.equal(report.fullPageGrossMarginMinor,null);
});
test('G14 foreign movement COGS provenance cannot count as source-verified',async()=>{
  const report=await loadVerifiedMarginPage(transactionFor('100',{wrongProduct:true}),
    'shop-a',30,1,20);
  assert.equal(report.invoices[0].coverage,'MISSING_SALE_COGS');
  assert.equal(report.invoices[0].grossMarginMinor,null);
  assert.equal(report.productMarginsOnPage.length,0);
});
