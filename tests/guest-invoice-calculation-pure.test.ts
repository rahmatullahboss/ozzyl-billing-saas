import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGuestInvoice,formatGuestMoney,newGuestInvoice,validateGuestInvoice,
  type GuestInvoice,type GuestCurrency
} from '../shared/guest-invoice-contract.js';

function invoice(currency:GuestCurrency='BDT'):GuestInvoice {
  const d=newGuestInvoice();
  return {...d,number:'LOCAL-TEST2026',businessName:'Ozzyl Example',
    customerName:'Customer Example',issueDate:'2026-11-17',dueDate:'2026-11-20',
    currency,lines:[{id:'line-1',description:'Service',unit:'hour',quantity:'2',unitPrice:'125.50'}],
    discount:'0',taxRate:'0',shipping:'0',paid:'0'};
}

test('guest draft identity has no POS payment/stock/shop authority',()=>{
  const d=invoice();
  validateGuestInvoice(d);
  assert.match(d.number,/^LOCAL-/);
  assert.equal('payments' in d,false);
  assert.equal('shopId' in d,false);
  assert.equal('stock' in d,false);
  assert.equal(calculateGuestInvoice(d).totalMinor,25100n);
});
test('BDT, USD, EUR, GBP use exact integer paid/due without posting a payment',()=>{
  for(const currency of ['BDT','USD','EUR','GBP'] as const) {
    const d={...invoice(currency),paid:'100.25'};
    const r=calculateGuestInvoice(d);
    assert.deepEqual([r.subtotalMinor,r.totalMinor,r.paidMinor,r.dueMinor],
      [25100n,25100n,10025n,15075n]);
    assert.match(formatGuestMoney(r.dueMinor,currency,'en'),/150\.75/);
    assert.throws(()=>calculateGuestInvoice({...d,paid:'251.01'}),/পরিশোধিত/);
  }
});
test('fractional unit quantity has three-place precision and HALF_UP money rounding',()=>{
  const d=invoice();
  d.lines=[
    {id:'m',description:'Meter',unit:'m',quantity:'0.333',unitPrice:'1.01'},
    {id:'p',description:'Piece',unit:'pcs',quantity:'1',unitPrice:'0.01'}
  ];
  const r=calculateGuestInvoice(d);
  assert.deepEqual(r.lines.map(l=>l.amountMinor),[34n,1n]);
  assert.equal(r.totalMinor,35n);
});
test('discount, tax and shipping use exact integer money',()=>{
  const d=invoice();
  d.lines[0].unitPrice='200';
  d.discount='50';d.taxRate='10';d.shipping='20';
  const r=calculateGuestInvoice(d);
  assert.deepEqual([r.subtotalMinor,r.discountMinor,r.taxMinor,r.shippingMinor,r.totalMinor],
    [40000n,5000n,3500n,2000n,40500n]);
});
test('JPY and KWD currency precision is never silently converted into two decimals',()=>{
  const j=invoice('JPY');j.lines[0].unitPrice='101';
  assert.equal(calculateGuestInvoice(j).totalMinor,202n);
  assert.throws(()=>calculateGuestInvoice({...j,lines:[{...j.lines[0],unitPrice:'1.5'}]}),/দশমিক/);
  const k=invoice('KWD');k.lines[0].unitPrice='1.234';
  assert.equal(calculateGuestInvoice(k).totalMinor,2468n);
});
test('forged invoice identity, invalid date, discount and quantity fail closed',()=>{
  const d=invoice();
  for(const change of [
    {number:'POS-1001'},{businessName:''},{customerName:''},
    {issueDate:'2026-02-30'},{dueDate:'2026-11-01'},
    {currency:'BOGUS' as GuestCurrency},{discount:'500'}
  ]) assert.throws(()=>validateGuestInvoice({...d,...change}));
  assert.throws(()=>calculateGuestInvoice({...d,lines:[{...d.lines[0],quantity:'0'}]}),/শূন্য/);
  assert.throws(()=>calculateGuestInvoice({...d,lines:[{...d.lines[0],quantity:'0.0001'}]}),/৩ দশমিক/);
});
test('legacy guest draft paid field can be omitted without a fake paid amount',()=>{
  const d=invoice();delete d.paid;
  validateGuestInvoice(d);
  const r=calculateGuestInvoice(d);
  assert.equal(r.paidMinor,0n);
  assert.equal(r.dueMinor,r.totalMinor);
});