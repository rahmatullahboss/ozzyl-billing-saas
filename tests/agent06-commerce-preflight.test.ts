import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CommercePreflightError,checkHeldDraftRevision,quoteExchangeDifference
} from '../src/commerce/agent06-preflight.js';

const base={
  actorShopId:'shop-a',draftShopId:'shop-a',
  actorUserId:'cashier-a',draftOwnerUserId:'cashier-a',
  actorRole:'CASHIER' as const,currentRevision:1,expectedRevision:1,
  expiresAt:'2026-11-18T12:00:00.000Z',now:'2026-11-11T12:00:00.000Z'
};

function rejectsWithCode(fn:()=>unknown,code:string){
  assert.throws(fn,(error:unknown)=>
    error instanceof CommercePreflightError&&error.code===code);
}

test('G10 exact money: extra collection, equal exchange and manual refund owed',()=>{
  assert.deepEqual(quoteExchangeDifference({returnedCreditMinor:'50000',replacementTotalMinor:'79999'}),{
    differenceMinor:'29999',additionalCollectionMinor:'29999',
    manualRefundDueMinor:'0',action:'EXTRA_COLLECTION'
  });
  assert.deepEqual(quoteExchangeDifference({returnedCreditMinor:'50000',replacementTotalMinor:'50000'}),{
    differenceMinor:'0',additionalCollectionMinor:'0',
    manualRefundDueMinor:'0',action:'EVEN'
  });
  assert.deepEqual(quoteExchangeDifference({returnedCreditMinor:'50000',replacementTotalMinor:'27001'}),{
    differenceMinor:'-22999',additionalCollectionMinor:'0',
    manualRefundDueMinor:'22999',action:'MANUAL_REFUND_DUE'
  });
});

test('G10 rejects invented credit, empty replacement and unsafe/non-integer money',()=>{
  rejectsWithCode(()=>quoteExchangeDifference({returnedCreditMinor:'0',replacementTotalMinor:'1'}),'EXCHANGE_CREDIT_REQUIRED');
  rejectsWithCode(()=>quoteExchangeDifference({returnedCreditMinor:'1',replacementTotalMinor:'0'}),'REPLACEMENT_REQUIRED');
  for(const invalid of ['2.50','-1','+1','01','NaN','9007199254740992','1e3','']){
    rejectsWithCode(()=>quoteExchangeDifference({returnedCreditMinor:invalid,replacementTotalMinor:'1'}),'INVALID_MINOR_AMOUNT');
  }
});

test('G12 two-shop isolation denies even an otherwise matching user and revision',()=>{
  rejectsWithCode(()=>checkHeldDraftRevision({...base,draftShopId:'shop-b'}),'DRAFT_NOT_FOUND');
  rejectsWithCode(()=>checkHeldDraftRevision({...base,actorShopId:''}),'DRAFT_NOT_FOUND');
});

test('G12 owner can manage same-shop draft; cashier cannot edit another cashiers draft',()=>{
  assert.deepEqual(checkHeldDraftRevision(base),{nextRevision:2});
  assert.deepEqual(checkHeldDraftRevision({...base,actorRole:'OWNER',actorUserId:'owner-a'}),{nextRevision:2});
  rejectsWithCode(()=>checkHeldDraftRevision({...base,actorUserId:'cashier-b'}),'DRAFT_FORBIDDEN');
  rejectsWithCode(()=>checkHeldDraftRevision({...base,actorRole:'PLATFORM_ADMIN' as 'OWNER'}),'DRAFT_FORBIDDEN');
});

test('G12 stale device conflicts, revisions never overwrite newer edits',()=>{
  assert.deepEqual(checkHeldDraftRevision(base),{nextRevision:2});
  rejectsWithCode(()=>checkHeldDraftRevision({...base,currentRevision:2,expectedRevision:1}),'DRAFT_STALE_VERSION');
  assert.deepEqual(checkHeldDraftRevision({...base,currentRevision:2,expectedRevision:2}),{nextRevision:3});
});

test('G12 expired draft is not editable including at exact expiry time',()=>{
  rejectsWithCode(()=>checkHeldDraftRevision({...base,now:base.expiresAt}),'DRAFT_EXPIRED');
  rejectsWithCode(()=>checkHeldDraftRevision({...base,now:'2026-11-20T00:00:00Z'}),'DRAFT_EXPIRED');
  rejectsWithCode(()=>checkHeldDraftRevision({...base,expiresAt:'invalid'}),'DRAFT_EXPIRED');
});

test('G12 rejects corrupt/overflow revision counters',()=>{
  for(const invalid of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1]){
    rejectsWithCode(()=>checkHeldDraftRevision({...base,currentRevision:invalid}),'DRAFT_VERSION_INVALID');
  }
  rejectsWithCode(()=>checkHeldDraftRevision({...base,currentRevision:Number.MAX_SAFE_INTEGER,expectedRevision:Number.MAX_SAFE_INTEGER}),'DRAFT_VERSION_INVALID');
});
