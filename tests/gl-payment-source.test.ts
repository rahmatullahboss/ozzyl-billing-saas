import test from 'node:test';
import assert from 'node:assert/strict';
import {proposePaymentJournal,readPaymentSourceTx,type PaymentAccountMapping,type PaymentSource} from '../src/retail/gl-payment-source.js';
import {compareJournalReceipt,type JournalAccount} from '../src/retail/gl-journal-proposal.js';
import type {G16Principal,G16Tx} from '../src/branch/g16-common.js';
const shop='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const ids=['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666'];
const slots=['RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING'] as const;
const accounts:JournalAccount[]=ids.map((id,i)=>({id,shopId:shop,code:slots[i],name:slots[i],active:true,revision:'1',kind:'ASSET'}));
const mapping:PaymentAccountMapping={shopId:shop,slots:Object.fromEntries(slots.map((s,i)=>[s,{accountId:ids[i],accountRevision:'1'}]))};
const payment:PaymentSource={shopId:shop,paymentId:'77777777-7777-4777-8777-777777777777',invoiceId:'88888888-8888-4888-8888-888888888888',
 method:'CASH',amountMinor:'9007199254740993',receivedOn:'2026-12-04',recordedAt:'2026-12-04T18:00:00.000001Z',
 recordedDhakaDay:'2026-12-05',invoiceCreatedAt:'2026-12-04T12:00:00.000000Z',invoiceDhakaDay:'2026-12-04'};
test('each canonical payment method maps exact amount to distinct clearing and receivable; no verified cash or settlement',()=>{
 for(const [i,method] of ['CASH','MANUAL_BANK','MANUAL_MOBILE'].entries()){
  const r=proposePaymentJournal({...payment,method},mapping,accounts);
  assert.equal(r.status,'PROPOSED');assert.equal(r.proposal!.lines[0].accountId,ids[i+1]);
  assert.equal(r.proposal!.lines[1].accountId,ids[0]);assert.equal(r.check!.debitMinor,payment.amountMinor);
  assert.equal(r.check!.creditMinor,payment.amountMinor);assert.equal(r.proposal!.effectiveDay,payment.receivedOn);
  assert.equal(r.settlementVerified,false);assert.equal(r.physicalCashVerified,false);assert.equal(r.canPostJournal,false);
 }
});
test('method change for same canonical payment ID conflicts, not a second event',()=>{
 const a=proposePaymentJournal(payment,mapping,accounts).check!;
 const b=proposePaymentJournal({...payment,method:'MANUAL_BANK'},mapping,accounts).check!;
 assert.equal(a.sourceKey,b.sourceKey);assert.equal(compareJournalReceipt(b,{sourceKey:a.sourceKey!,proposalDigest:a.proposalDigest!}),'SOURCE_CONFLICT');
 assert.equal(compareJournalReceipt(a,{sourceKey:a.sourceKey!,proposalDigest:a.proposalDigest!}),'EXACT_REPLAY');
});
test('missing legacy dates, pre-invoice timestamp, impossible date and inconsistent Dhaka dates blocked',()=>{
 for(const patch of [{receivedOn:null},{recordedAt:null},{recordedAt:'2026-12-04T11:00:00.000000Z'},
 {receivedOn:'2026-12-03'},{receivedOn:'2026-12-06'},{receivedOn:'2026-02-30'},{recordedDhakaDay:'2026-12-04'},
 {recordedAt:'2026-12-04T24:00:00.000000Z'}]){
  assert.equal(proposePaymentJournal({...payment,...patch},mapping,accounts).status,'BLOCKED');
 }
});
test('zero/negative/overflow, exchange credit and unknown methods require separate policy',()=>{
 for(const amountMinor of ['0','-1','1.2','9223372036854775808'])assert.equal(proposePaymentJournal({...payment,amountMinor},mapping,accounts).status,'BLOCKED');
 for(const method of ['EXCHANGE_CREDIT','CASH_REFUND','OTHER'])assert.equal(proposePaymentJournal({...payment,method},mapping,accounts).status,'BLOCKED');
});
test('tenant mismatch, stale/inactive/missing/aliased/wrong-category mapping fails',()=>{
 assert.equal(proposePaymentJournal(payment,{...mapping,shopId:other},accounts).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,mapping,accounts.map(a=>({...a,shopId:other}))).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,mapping,accounts.map(a=>({...a,active:false}))).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,mapping,accounts.map(a=>({...a,revision:'2'}))).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,mapping,accounts.map(a=>({...a,kind:'REVENUE'}))).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,{shopId:shop,slots:{RECEIVABLE:mapping.slots.RECEIVABLE}},accounts).status,'BLOCKED');
 assert.equal(proposePaymentJournal(payment,{shopId:shop,slots:{...mapping.slots,CASH_RECORDED_CLEARING:mapping.slots.RECEIVABLE}},accounts).status,'BLOCKED');
});
test('reader reuses G16 owner proof, explicit tenant/payment IDs, no aggregate or fallback',async()=>{
 const calls:{sql:string;args:unknown[]}[]=[];
 const tx={query:async(sql:string,args:unknown[]=[])=>{
  calls.push({sql,args});if(calls.length===1)return {rows:[{scope:shop}]};
  if(calls.length===2)return {rows:[]};return {rows:[payment]};
 }} as unknown as G16Tx;
 const principal={actor:{shopId:shop,id:ids[0],role:'OWNER'},sessionHash:'test-only'} as G16Principal;
 assert.deepEqual(await readPaymentSourceTx(tx,principal,payment.paymentId),payment);
 assert.equal(calls[1].args[4],true);
 assert.deepEqual(calls[2].args,[shop,payment.paymentId]);
 assert.match(calls[2].sql,/p\.shop_id=\$1::uuid AND p\.id=\$2::uuid/);
 assert.doesNotMatch(calls[2].sql,/COALESCE|SUM\(|INSERT|UPDATE|DELETE/i);
 await assert.rejects(readPaymentSourceTx(tx,principal,'not-a-uuid'),/GL_INVALID_PAYMENT_ID/);
});
test('reader rejects wrong scope before querying payment',async()=>{
 let calls=0;
 const tx={query:async()=>{calls++;return {rows:[{scope:other}]};}} as unknown as G16Tx;
 const principal={actor:{shopId:shop,id:ids[0],role:'OWNER'},sessionHash:'test-only'} as G16Principal;
 await assert.rejects(readPaymentSourceTx(tx,principal,payment.paymentId));assert.equal(calls,1);
});
