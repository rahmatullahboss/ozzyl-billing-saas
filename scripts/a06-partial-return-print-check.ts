import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {InvoicePaper,type PrintableInvoice} from '../web/InvoiceTemplates.js';

const bill:PrintableInvoice={
  number:'A06-027',issuedAt:'2026-10-28T11:00:00+06:00',status:'REFUNDED',
  totalMinor:47500,trackedOrder:true,customerName:'Synthetic A06',customerPhone:'01712345678',
  storeName:'A06 Test Shop',storeAddress:'',storePhone:'',storeLogoDataUrl:null,footer:'Test only',
  lines:[{description:'Synthetic stock',quantity:'5',unitPriceMinor:10000,lineTotalMinor:50000}],
  payments:[{method:'CASH',amountMinor:20000}],
  refund:null,refunds:[
    {id:'first-money-out',amountMinor:5000,method:'MANUAL_BANK',reason:'Inspected partial',
      reference:'A06-A',recordedAt:'2026-10-30T11:00:00+06:00',recordedOnly:true},
    {id:'second-money-out',amountMinor:15000,method:'CASH',reason:'Final return',
      reference:'A06-B',recordedAt:'2026-11-07T11:00:00+06:00',recordedOnly:true}
  ],
  refundRecordedMinor:20000,creditAdjustedMinor:47500,adjustedTotalMinor:0,
  netReceivedMinor:0,dueMinor:0,
  creditEvents:[
    {amountMinor:9500,reason:'Unhanded cancellation',recordedAt:'2026-10-29T11:00:00+06:00',nonCash:true},
    {amountMinor:9500,reason:'Inspected return',recordedAt:'2026-10-30T11:00:00+06:00',nonCash:true},
    {amountMinor:28500,reason:'Final inspected return',recordedAt:'2026-11-07T11:00:00+06:00',nonCash:true}
  ]
};

test('A06 partial return printable POS80 and A4 show both refunds and all noncash credits, not original due',()=>{
  for(const paper of ['POS80','A4'] as const){
    const html=renderToStaticMarkup(React.createElement(InvoicePaper,{bill,template:'classic',paper}));
    assert.match(html,/রিফান্ডের মোট রেকর্ড/);
    assert.match(html,/Inspected partial/);
    assert.match(html,/Final return/);
    assert.match(html,/Unhanded cancellation/);
    assert.match(html,/Inspected return/);
    assert.match(html,/Final inspected return/);
    assert.match(html,/রিফান্ড-পরবর্তী আদায়/);
    assert.match(html,/বাকি টাকা/);
    assert.ok(!html.includes('বাকি টাকা</span><strong>৳275.00</strong>'),
      'original 47500-20000 due must never be printed after full credit');
    assert.match(html,/স্বয়ংক্রিয়ভাবে ফেরত যায়নি/);
  }
});
test('A06 active partial credit-only print does not invent a cash refund row',()=>{
  const active:PrintableInvoice={...bill,status:'POSTED',totalMinor:20000,
    refund:null,refunds:[],refundRecordedMinor:0,creditAdjustedMinor:10000,
    adjustedTotalMinor:10000,netReceivedMinor:0,dueMinor:10000,payments:[],
    creditEvents:[{amountMinor:10000,reason:'Credit only',recordedAt:'2026-11-07T11:00:00+06:00',nonCash:true}]};
  const html=renderToStaticMarkup(React.createElement(InvoicePaper,{bill:active,template:'classic',paper:'POS58'}));
  assert.match(html,/Credit only/);
  assert.doesNotMatch(html,/রিফান্ডের মোট রেকর্ড/);
  assert.match(html,/বাকি টাকা/);
});
