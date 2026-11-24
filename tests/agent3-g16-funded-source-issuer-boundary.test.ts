import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {allocateG16WarrantyOriginalPaidSourceTx} from
  '../src/commerce/exchange-g16-funded-payment-source.js';

const shopId=randomUUID(),actorId=randomUUID(),claimId=randomUUID();
const originalInvoiceId=randomUUID(),originalReturnId=randomUUID();
const internalRefundId=randomUUID(),physicalRefundId=randomUUID();
const allocationId=randomUUID(),originalPaymentId=randomUUID();
const actor={shopId,id:actorId,role:'OWNER'} as any;
const base={claimId,originalInvoiceId,originalReturnId,originalRefundId:internalRefundId,
  expectedAmountMinor:'2000',expectedInternalCreditMinor:'2000',
  originalInternalAllocationId:allocationId};
const reply={claimId,originalReturnId,refundId:internalRefundId,originalInvoiceId,
  allocatedMinor:2000,
  sourcePayments:[{paymentId:originalPaymentId,amountMinor:2000}],
  cashPayoutRecordVerified:false,providerSettlementVerified:false};

function staged(how:'VALID'|'MISSING_PAIR'|'FORGED_PAIR'|'UNLINKED'|'BANK_SETTLED'|'MISSING_WRITER'|'CASH_SPLIT'){
 let count=0;
 const tx={query:async (sql:string)=>{
  count++;
  if(sql.includes('FROM g10_exchange_allocations a'))
    return how==='MISSING_PAIR'?{rowCount:0,rows:[]}:{rowCount:1,rows:[{
      allocated:how==='FORGED_PAIR'?'2500':how==='CASH_SPLIT'?'1500':'2000',refund_id:internalRefundId}]};
  if(sql.includes('SELECT public.g16_allocate_original_warranty_paid_source')) {
    if(how==='MISSING_WRITER')throw Object.assign(new Error('NOT_ADMITTED'),{code:'42883'});
    return {rowCount:1,rows:[{receipt:{...reply,
      ...(how==='CASH_SPLIT'?{refundId:physicalRefundId,allocatedMinor:500,
        sourcePayments:[{paymentId:originalPaymentId,amountMinor:500}],
        cashPayoutRecordVerified:true}:{}),
      ...(how==='BANK_SETTLED'?{providerSettlementVerified:true}:{})}}]};
  }
  if(sql.includes('FROM g16_refund_payment_allocations'))
    return {rowCount:1,rows:[{total:how==='UNLINKED'?'0':how==='CASH_SPLIT'?'500':'2000',count:'1'}]};
  throw Error('UNEXPECTED SQL: '+sql);
 }} as any;
 return {tx,calls:()=>count};
}
test('exact G10 protected original and attributed payer receipt stays noncertified before COMMIT',async()=>{
 const {tx,calls}=staged('VALID');
 const r=await allocateG16WarrantyOriginalPaidSourceTx(tx,actor,'a'.repeat(64),base);
 assert.equal(r.allocatedMinor,'2000');
 assert.equal(r.originalPaymentSourceCount,1);
 assert.equal(r.providerSettlementVerified,false);
 assert.equal(r.postingAllowed,false);
 assert.equal(r.commitCertified,false);
 assert.equal(calls(),3);
});
test('claim-bound cash split receipt remains owner-attested, not provider settlement',async()=>{
 const {tx}=staged('CASH_SPLIT');
 const r=await allocateG16WarrantyOriginalPaidSourceTx(tx,actor,'a'.repeat(64),{
   ...base,originalRefundId:physicalRefundId,expectedAmountMinor:'500',
   expectedInternalCreditMinor:'1500'});
 assert.equal(r.cashPayoutRecordVerified,true);
 assert.equal(r.providerSettlementVerified,false);
 assert.equal(r.allocatedMinor,'500');
 assert.equal(r.commitCertified,false);
});
test('G10 issuer absence, forged backed amount, and unlinked original payer always deny',async()=>{
 for(const [how,code] of [
  ['MISSING_PAIR','G16_FUNDED_SOURCE_G10_ISSUER_RECEIPT_MISSING'],
  ['FORGED_PAIR','G16_FUNDED_SOURCE_G10_ISSUER_RECEIPT_MISSING'],
  ['UNLINKED','G16_FUNDED_SOURCE_ORIGINAL_RECEIPT_NOT_POSTED'],
  ['BANK_SETTLED','G16_FUNDED_SOURCE_ORIGINAL_RECEIPT_MISMATCH']
 ] as const){
  const {tx}=staged(how);
  await assert.rejects(allocateG16WarrantyOriginalPaidSourceTx(tx,actor,
    'a'.repeat(64),base),(e:any)=>e.code===code,how);
 }
});
test('no owner, no session proof, bad money or missing SQL never produces a receipt',async()=>{
 const {tx,calls}=staged('VALID');
 await assert.rejects(allocateG16WarrantyOriginalPaidSourceTx(tx,{...actor,role:'CASHIER'},
   'a'.repeat(64),base),{code:'G16_FUNDED_SOURCE_APPROVED_OWNER_AND_ISSUER_REQUIRED'});
 await assert.rejects(allocateG16WarrantyOriginalPaidSourceTx(tx,actor,null,base),
   {code:'G16_FUNDED_SOURCE_APPROVED_OWNER_AND_ISSUER_REQUIRED'});
 await assert.rejects(allocateG16WarrantyOriginalPaidSourceTx(tx,actor,
   'a'.repeat(64),{...base,expectedAmountMinor:'0'}),
   {code:'G16_FUNDED_SOURCE_UNSAFE_AMOUNT'});
 assert.equal(calls(),0);
 const missing=staged('MISSING_WRITER');
 await assert.rejects(allocateG16WarrantyOriginalPaidSourceTx(
   missing.tx,actor,'a'.repeat(64),base),(e:any)=>e.code==='42883');
});
