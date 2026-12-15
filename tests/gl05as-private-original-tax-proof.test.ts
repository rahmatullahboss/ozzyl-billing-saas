import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessPrivateOriginalTaxProof} from '../src/retail/gl-partial-original-tax-proof.js';
import type {InvoiceFinancialSource} from '../src/retail/gl-partial-tax-receivable-review.js';

const shop='44444444-4444-4444-8444-444444444444';
const invoice='55555555-5555-4555-8555-555555555555';
const app:InvoiceFinancialSource={
 invoiceTotalMinor:'1100',invoicePaidMinor:'600',invoiceDiscountMinor:'0',
 lineGrossMinor:'1000',lineCount:'1',
 taxSnapshotCount:null,taxSubtotalMinor:null,taxMinor:null,taxTotalMinor:null,
 taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null
};
const proof={
 shopId:shop,invoiceId:invoice,invoiceTotalMinor:'1100',invoicePaidMinor:'600',
 invoiceDiscountMinor:'0',lineGrossMinor:'1000',lineCount:'1',
 taxSnapshotCount:'1',taxSubtotalMinor:'1000',taxMinor:'100',taxTotalMinor:'1100',
 taxRateBps:'1000',taxPolicyVersion:'3',taxCalculationMode:'EXCLUSIVE'
};
const run=(p:unknown=proof,a:InvoiceFinancialSource=app,s=shop,i=invoice)=>
 assessPrivateOriginalTaxProof(s,i,a,p);
test('GL05AS matches original taxed invoice but never allocates or posts tax/AR',()=>{
 const r=run();
 assert.equal(r.status,'MATCHED_NOT_ALLOCATED');
 assert.equal(r.originalTaxMinor,'100');
 assert.deepEqual([r.financialSource?.taxSnapshotCount,r.financialSource?.taxMinor],['1','100']);
 assert.equal(r.taxAllocationMinor,null);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.taxAdjustmentPosted,false);
 assert.equal(r.refundSettlementVerified,false);
 assert.deepEqual(r.blockers,[]);
});
test('GL05AS reconciles a strictly legacy zero-tax original without inventing a tax snapshot',()=>{
 const s={...app,invoiceTotalMinor:'1000'};
 const r=run({...proof,invoiceTotalMinor:'1000',taxSnapshotCount:'0',
  taxSubtotalMinor:null,taxMinor:null,taxTotalMinor:null,
  taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null},s);
 assert.equal(r.status,'MATCHED_NOT_ALLOCATED');
 assert.equal(r.originalTaxMinor,'0');
 assert.equal(r.financialSource?.taxSnapshotCount,'0');
 assert.equal(r.financialSource?.taxMinor,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05AS rejects cross-tenant, cross-invoice and extra unexpected payload fields',()=>{
 for(const [label,p] of [
  ['shop',{...proof,shopId:'11111111-1111-4111-8111-111111111111'}],
  ['invoice',{...proof,invoiceId:'22222222-2222-4222-8222-222222222222'}],
  ['pii',{...proof,customerName:'secret'}],
  ['missing',(({taxMinor,...rest})=>rest)(proof)],
  ['array',[proof]],['nil',null]
 ] as const){
  const r=run(p);
  assert.equal(r.status,'BLOCKED',label);
  assert.equal(r.financialSource,null,label);
 }
});
test('GL05AS rejects forged money, line counts and modified existing source',()=>{
 const cases=[
  [proof,{...app,invoicePaidMinor:'601'}],
  [{...proof,invoicePaidMinor:'601'},app],
  [{...proof,invoiceTotalMinor:'1101'},app],
  [{...proof,lineGrossMinor:'999'},app],
  [{...proof,lineCount:'1001'},{...app,lineCount:'1001'}],
  [{...proof,invoiceDiscountMinor:'1001'},{...app,invoiceDiscountMinor:'1001'}],
  [{...proof,invoicePaidMinor:'1101'},{...app,invoicePaidMinor:'1101'}],
  [proof,{...app,taxSnapshotCount:'1'}],
  [proof,{...app,taxMinor:'100'}]
 ] as const;
 for(const [i,[p,a]] of cases.entries())assert.equal(run(p,a).status,'BLOCKED',String(i));
});
test('GL05AS fails closed on every inconsistent snapshot and rounding case',()=>{
 for(const [label,p] of [
  ['rate',{...proof,taxRateBps:'900'}],
  ['total',{...proof,taxTotalMinor:'1099'}],
  ['tax',{...proof,taxMinor:'101'}],
  ['subtotal',{...proof,taxSubtotalMinor:'999'}],
  ['policy',{...proof,taxPolicyVersion:'-1'}],
  ['mode',{...proof,taxCalculationMode:'INCLUSIVE'}],
  ['count',{...proof,taxSnapshotCount:'2'}],
  ['huge',{...proof,taxMinor:'9007199254740992'}],
  ['notint',{...proof,taxMinor:'100.0'}],
  ['zeroSnapshotTax',{...proof,taxSnapshotCount:'0'}]
 ] as const){
  const r=run(p);
  assert.equal(r.status,'BLOCKED',label);
  assert.equal(r.originalTaxMinor,null,label);
  assert.equal(r.canPostJournal,false,label);
 }
});
test('GL05AS SQL candidate is private and does not enable normal app tax SELECT or financial writes',()=>{
 const sql=readFileSync(new URL('../sql/candidates/gl05as_partial_original_tax_private_UNNUMBERED.sql',import.meta.url),'utf8');
 assert.match(sql,/SECURITY DEFINER SET search_path=pg_catalog,public/);
 assert.match(sql,/g17_chart_owner_authorized\(p_shop\)/);
 assert.match(sql,/s\.token_hash=encode\(sha256/);
 assert.match(sql,/invoice_tax_snapshots/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.g17_private_partial_original_tax_evidence\(uuid,uuid\) FROM PUBLIC,ozzyl_app;/);
 assert.doesNotMatch(sql,/\bGRANT\s+(?:EXECUTE|SELECT)\b/i);
 assert.doesNotMatch(sql,/\b(?:INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i);
});
