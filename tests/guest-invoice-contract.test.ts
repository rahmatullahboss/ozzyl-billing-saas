import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateGuestInvoice,formatGuestMoney,newGuestInvoice,
  validateGuestInvoice,type GuestCurrency,type GuestInvoice} from '../shared/guest-invoice-contract.js';
import {validateGuestDraft} from '../web/guest-invoice-store.js';

function invoice(currency:GuestCurrency='BDT'):GuestInvoice {
  const d=newGuestInvoice();
  return {...d,number:'LOCAL-TEST2026',businessName:'Example Shop',customerName:'Test Buyer',
    issueDate:'2026-11-11',dueDate:'2026-11-20',
    currency,discount:'0',shipping:'0',taxRate:'0',
    lines:[{id:'line-1',description:'Service',unit:'hour',quantity:'2',unitPrice:'125.50'}]};
}
test('standalone free invoice never assumes POSTED sale, uses LOCAL draft identity',()=>{
  const d=invoice();
  assert.match(d.number,/^LOCAL-/);
  assert.equal('payments' in d,false);
  assert.equal('shopId' in d,false);
  assert.equal('stock' in d,false);
  validateGuestInvoice(d);
  assert.equal(calculateGuestInvoice(d).totalMinor,25100n);
});
test('BDT and USD retain two-decimal minor-unit totals and independent locale presentation',()=>{
  for(const currency of ['BDT','USD'] as const){
    const d=invoice(currency);
    const result=calculateGuestInvoice(d);
    assert.equal(result.scale,2);
    assert.equal(result.totalMinor,25100n);
    assert.match(formatGuestMoney(result.totalMinor,currency,'en'),/251\.00/);
  }
  assert.match(formatGuestMoney(25100n,'BDT','bn'),/২৫১/);
  assert.match(formatGuestMoney(25100n,'USD','en'),/\$/);
});

test('fractional units use exact 3 decimals and HALF_UP line rounding',()=>{
  const d=invoice();
  d.lines=[{id:'a',description:'Meter',unit:'m',quantity:'0.333',unitPrice:'1.01'},
    {id:'b',description:'Second',unit:'pcs',quantity:'1',unitPrice:'0.01'}];
  const x=calculateGuestInvoice(d);
  assert.equal(x.lines[0].amountMinor,34n);
  assert.equal(x.lines[1].amountMinor,1n);
  assert.equal(x.totalMinor,35n);
});
test('JPY 0 and KWD 3 decimal scales are not silently rounded into BDT',()=>{
  const j=invoice('JPY');
  j.lines[0].unitPrice='101';
  assert.equal(calculateGuestInvoice(j).totalMinor,202n);
  assert.throws(()=>calculateGuestInvoice({...j,lines:[{...j.lines[0],unitPrice:'1.5'}]}),/দশমিক/);
  const k=invoice('KWD');
  k.lines[0].unitPrice='1.234';
  assert.equal(calculateGuestInvoice(k).totalMinor,2468n);
  assert.match(formatGuestMoney(2468n,'KWD','en'),/2\.468/);
});
test('discount, tax and shipping are exact, with no posted payment',()=>{
  const d=invoice();
  d.lines[0].unitPrice='200';
  d.discount='50';
  d.taxRate='10';
  d.shipping='20';
  const r=calculateGuestInvoice(d);
  assert.deepEqual([r.subtotalMinor,r.discountMinor,r.taxMinor,r.shippingMinor,r.totalMinor],
    [40000n,5000n,3500n,2000n,40500n]);
});
test('rejects invalid money, date, currency, quantity, discount and negative rate',()=>{
  const d=invoice();
  for(const patch of [
    {discount:'500'},{shipping:'-1'},{taxRate:'105'},{taxRate:'-5'},
    {issueDate:'2026-02-30'},{dueDate:'2026-11-01'},
    {currency:'XYZ'},{businessName:''},{customerName:''}
  ]){
    assert.throws(()=>validateGuestInvoice({...d,...patch} as GuestInvoice),JSON.stringify(patch));
  }
  assert.throws(()=>calculateGuestInvoice({...d,lines:[{...d.lines[0],quantity:'0'}]}),/শূন্য/);
  assert.throws(()=>calculateGuestInvoice({...d,lines:[{...d.lines[0],quantity:'1.0001'}]}),/৩ দশমিক/);
});
test('four requested currencies compute paid and due in exact minor units',()=>{
  for(const currency of ['BDT','USD','EUR','GBP'] as const){
    const d=invoice(currency);
    d.paid='100.25';
    const result=calculateGuestInvoice(d);
    assert.equal(result.totalMinor,25100n,currency);
    assert.equal(result.paidMinor,10025n,currency);
    assert.equal(result.dueMinor,15075n,currency);
    assert.match(formatGuestMoney(result.dueMinor,currency,'en'),/150\.75/);
    assert.equal(calculateGuestInvoice({...d,paid:'251'}).dueMinor,0n);
    assert.throws(()=>calculateGuestInvoice({...d,paid:'251.01'}),/পরিশোধিত/);
    assert.throws(()=>calculateGuestInvoice({...d,paid:'-1'}),/টাকার পরিমাণ/);
  }
});
test('legacy guest backups omit paid without losing old draft or mutating POS receipts',()=>{
  const d=invoice('GBP');
  const legacy={...d};
  delete legacy.paid;
  assert.equal(validateGuestDraft(legacy).paid,undefined);
  validateGuestInvoice(legacy);
  const totals=calculateGuestInvoice(legacy);
  assert.equal(totals.paidMinor,0n);
  assert.equal(totals.dueMinor,totals.totalMinor);
  assert.throws(()=>validateGuestDraft({...legacy,paid:{secret:'invalid'}}),/সীমা/);
});
test('incomplete draft may be stored but cannot be printed',()=>{
  const draft=newGuestInvoice();
  assert.equal(validateGuestDraft(draft).schema,1);
  assert.throws(()=>validateGuestInvoice(draft),/ব্যবসা/);
  const bad={...draft,number:'POSTED-100'};
  assert.throws(()=>validateGuestDraft(bad),/ড্রাফট/);
});
test('invalid imported draft shape and oversized suspicious fields are denied',()=>{
  const draft=newGuestInvoice();
  assert.throws(()=>validateGuestDraft({...draft,lines:[{id:'x'}]}),/আইটেম/);
  assert.throws(()=>validateGuestDraft({...draft,notes:'x'.repeat(1501)}),/সীমা/);
  assert.throws(()=>validateGuestDraft({...draft,template:'danger'}),/সেটিং/);
});
