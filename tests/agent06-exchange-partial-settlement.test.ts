import test from 'node:test';
import assert from 'node:assert/strict';
import {quotePartialExchangeSettlement,CommercePreflightError}
  from '../src/commerce/agent06-preflight.js';

test('G10 extra collection can be partially recorded without inventing a second writer',()=>{
  const first=quotePartialExchangeSettlement({
    returnedCreditMinor:'45000',replacementTotalMinor:'100000',
    verifiedCollectedSoFarMinor:'15000',verifiedRefundRecordedSoFarMinor:'0'
  });
  assert.deepEqual({
    action:first.action,difference:first.differenceMinor,
    remaining:first.remainingCollectionMinor,refund:first.remainingRefundDueMinor,
    settled:first.settled
  },{action:'EXTRA_COLLECTION',difference:'55000',remaining:'40000',refund:'0',settled:false});
  assert.equal(first.postingAllowed,false);
  assert.equal(first.atomicPostingRequired,true);
});

test('G10 refund side records a partial manual liability only, no executed PSP transfer',()=>{
  const quote=quotePartialExchangeSettlement({
    returnedCreditMinor:'99000',replacementTotalMinor:'31000',
    verifiedCollectedSoFarMinor:'0',verifiedRefundRecordedSoFarMinor:'23000'
  });
  assert.equal(quote.recordedRefundSoFarMinor,'23000');
  assert.equal(quote.remainingRefundDueMinor,'45000');
  assert.equal(quote.recordedOnly,true);
  assert.equal(quote.settled,false);
});

test('G10 exact settlement is only a preview even when net difference is zero',()=>{
  const quote=quotePartialExchangeSettlement({
    returnedCreditMinor:'15000',replacementTotalMinor:'15000',
    verifiedCollectedSoFarMinor:'0',verifiedRefundRecordedSoFarMinor:'0'
  });
  assert.equal(quote.settled,true);
  assert.equal(quote.postingAllowed,false);
});

test('G10 disallows double-sided settlement, overcollection and overrefund',()=>{
  for(const input of [
    {returnedCreditMinor:'10000',replacementTotalMinor:'11000',
      verifiedCollectedSoFarMinor:'1001',verifiedRefundRecordedSoFarMinor:'0'},
    {returnedCreditMinor:'10000',replacementTotalMinor:'11000',
      verifiedCollectedSoFarMinor:'0',verifiedRefundRecordedSoFarMinor:'1'},
    {returnedCreditMinor:'11000',replacementTotalMinor:'10000',
      verifiedCollectedSoFarMinor:'1',verifiedRefundRecordedSoFarMinor:'0'},
    {returnedCreditMinor:'11000',replacementTotalMinor:'10000',
      verifiedCollectedSoFarMinor:'0',verifiedRefundRecordedSoFarMinor:'1001'}
  ]){
    assert.throws(()=>quotePartialExchangeSettlement(input),e=>
      e instanceof CommercePreflightError&&e.code==='EXCHANGE_SETTLEMENT_MISMATCH');
  }
});

test('G10 invalid evidence and overflow never produce financial postings',()=>{
  for(const value of ['-1','1.1','+10','9007199254740992']){
    assert.throws(()=>quotePartialExchangeSettlement({
      returnedCreditMinor:'100',replacementTotalMinor:'101',
      verifiedCollectedSoFarMinor:value,verifiedRefundRecordedSoFarMinor:'0'
    }),e=>e instanceof CommercePreflightError&&e.code==='INVALID_MINOR_AMOUNT');
  }
});
