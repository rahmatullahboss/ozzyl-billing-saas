import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  adjustedPostedInvoice,compareCustomerRanks,dhakaWindowStart,
  summarizeCustomerInvoices
} from '../src/customer-intelligence-metrics.js';
import {CUSTOMER_INTELLIGENCE_SQL} from '../src/customer-intelligence-service.js';

const issued='2026-11-09T12:00:00.000Z';
const post=(totalMinor:string,creditMinor='0',createdAt=issued)=>
  ({status:'POSTED',totalMinor,creditMinor,createdAt});

test('RI03 C01/C02: one-time, repeat and zero-purchase are distinct lifetime cohorts',()=>{
  assert.equal(summarizeCustomerInvoices([]).segment,'zeroPurchase');
  assert.equal(summarizeCustomerInvoices([post('1200')]).segment,'oneTime');
  const repeated=summarizeCustomerInvoices([post('1200'),post('800')]);
  assert.equal(repeated.segment,'repeat');
  assert.equal(repeated.qualifiedInvoiceCount,'2');
  assert.equal(repeated.adjustedBilledMinor,'2000');
  assert.equal(repeated.averageBilledMinor,'1000');
});

test('RI03 C03/C04: void/full refund excluded, partial returned credit deducted once',()=>{
  const sale=post('10000','3500');
  assert.equal(adjustedPostedInvoice({...sale,refundedCashMinor:'3500'}),6500n);
  const x=summarizeCustomerInvoices([
    sale,{...post('5000'),'status':'VOIDED'}, {...post('7000'),'status':'REFUNDED'}
  ]);
  assert.equal(x.qualifiedInvoiceCount,'1');
  assert.equal(x.adjustedBilledMinor,'6500');
  assert.equal(summarizeCustomerInvoices([{...post('7000'),status:'REFUNDED'}]).segment,'zeroPurchase');
});

test('RI03 C05/C06: archived customers remain segmentable; only explicit IDs can group sales',()=>{
  const customer={id:'shop-a/customer-1',phone:'+8801712345678',active:false};
  const anotherShop={id:'shop-b/customer-2',phone:customer.phone,active:true};
  assert.notEqual(customer.id,anotherShop.id);
  const archived={...customer,...summarizeCustomerInvoices([post('650')])};
  assert.equal(archived.active,false);assert.equal(archived.segment,'oneTime');
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/p\.shop_id=c\.shop_id AND p\.customer_id=c\.id/);
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/WHERE i\.shop_id=\$1 AND i\.status='POSTED'/);
  assert.doesNotMatch(CUSTOMER_INTELLIGENCE_SQL,/phone\s*=/i);
});

test('RI03 C07: Asia/Dhaka 30-day midnight is inclusive, preceding second excluded',()=>{
  const clock=new Date('2026-11-10T01:00:00.000Z');
  const from=dhakaWindowStart(clock,30);
  assert.equal(from.toISOString(),'2026-10-11T18:00:00.000Z');
  const summary=summarizeCustomerInvoices([
    post('500','0','2026-10-11T17:59:59.000Z'),
    post('700','0','2026-10-11T18:00:00.000Z')
  ],30,clock);
  assert.equal(summary.qualifiedInvoiceCount,'2');
  assert.equal(summary.windowInvoiceCount,'1');
  assert.equal(summary.windowAdjustedBilledMinor,'700');
  assert.equal(summary.adjustedBilledMinor,'1200');
});

test('RI03 C08/C09: deterministic ties and exact huge monetary totals',()=>{
  const big='9999999999999999999999999999999999999';
  const x=summarizeCustomerInvoices([post(big),post(big,'1')]);
  assert.equal(x.adjustedBilledMinor,(2n*BigInt(big)-1n).toString());
  assert.equal(compareCustomerRanks({id:'a',adjustedBilledMinor:big},
    {id:'b',adjustedBilledMinor:big}),-1);
  assert.equal(compareCustomerRanks({id:'z',adjustedBilledMinor:'3'},
    {id:'a',adjustedBilledMinor:'4'}),1);
});

test('RI03 rejects invalid credit and decimal/float money instead of guessing',()=>{
  assert.throws(()=>summarizeCustomerInvoices([post('100','101')]),/INTEGRITY/);
  assert.throws(()=>summarizeCustomerInvoices([post('1.5')]),/INTEGRITY/);
  assert.throws(()=>summarizeCustomerInvoices([post('-5')]),/INTEGRITY/);
});

test('RI03 C10/C11: SQL uses return aggregation, explicit scoped joins and missing-link coverage',()=>{
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/invoice_order_returns WHERE shop_id=\$1/);
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/invoice_order_partial_returns WHERE shop_id=\$1/);
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/GROUP BY shop_id,invoice_id/);
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/i\.customer_id IS NULL/);
  assert.match(CUSTOMER_INTELLIGENCE_SQL,/transaction_timestamp\(\)/);
});

test('RI03 C12/mobile: owner panel has no marketing opt-in or send and 390px rules',async()=>{
  const [ui,css]=await Promise.all([
    readFile(new URL('../web/CustomerIntelligencePanel.tsx',import.meta.url),'utf8'),
    readFile(new URL('../web/CustomerIntelligencePanel.css',import.meta.url),'utf8')
  ]);
  assert.match(ui,/if\(!owner\)return null/);
  assert.doesNotMatch(ui,/optIn\s*[:=]|marketingConsent\s*[:=]|sendSms\s*\(/i);
  assert.match(css,/@media\(max-width:430px\)/);
  assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
