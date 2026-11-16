import test from 'node:test';
import assert from 'node:assert/strict';
import {
  g10DraftFingerprint,g10PostingBlocker,g10AtomicBody,
  postG10AtomicExchange,readG10CommittedReceipt,requestG10Quote,
  type G10ExchangeDraft,type G10ServerQuote
} from '../web/commerce/g10-exchange-client.js';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const shopId=id(1),originalId=id(2),lineId=id(3),productId=id(4);
const draft: G10ExchangeDraft={
  originalInvoiceId:originalId,originalInvoiceLineId:lineId,returnedQuantity:'1',
  replacementProductId:productId,replacementQuantity:'1',reason:'Checked physical return',
  returnRestockable:true,originalReturnInspected:true,
  collectedNowMinor:'1000',collectionMethod:'MANUAL_MOBILE'
};
const quote:G10ServerQuote={
  verified:true,originalInvoiceId:originalId,originalInvoiceLineId:lineId,
  replacementProductId:productId,returnedQuantity:'1',replacementQuantity:'1',
  expectedReturnCreditBeforeMinor:'0',expectedReplacementUnitPriceMinor:6000,
  returnedCreditMinor:'5000',replacementTotalMinor:'6000',
  additionalCollectionMinor:'1000',manualRefundDueMinor:'0',
  postingAllowed:true,downgradeRefundWriterCertified:false
};
const blocker=(options:Partial<{role:'OWNER'|'CASHIER';enabled:boolean;shopId:string;
  draft:G10ExchangeDraft;quote:G10ServerQuote|null;quotedDraftFingerprint:string|null}>={})=>
  g10PostingBlocker({role:'OWNER',enabled:true,shopId,draft,quote,
    quotedDraftFingerprint:g10DraftFingerprint(draft),...options});

test('G10 Owner post contract demands verified same-draft server quote',()=>{
  assert.equal(blocker(),null);
  assert.equal(blocker({role:'CASHIER'}),'G10_OWNER_APPROVAL_REQUIRED');
  assert.equal(blocker({enabled:false}),'G10_NOT_ACTIVE');
  assert.equal(blocker({shopId:id(5),quote:null}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({quote:{...quote,postingAllowed:false}}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({draft:{...draft,replacementQuantity:'2'}}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({quotedDraftFingerprint:'stale'}),'G10_REQUOTE_REQUIRED');
});

test('G10 no forged money, overcollection or false refund certification',()=>{
  assert.equal(blocker({draft:{...draft,collectedNowMinor:'1001'}}),'G10_OVER_COLLECTION');
  assert.equal(blocker({draft:{...draft,collectionMethod:undefined}}),'G10_COLLECTION_METHOD_REQUIRED');
  assert.equal(blocker({quote:{...quote,returnedCreditMinor:'9000'}}),'G10_QUOTE_MISMATCH');
  const lower={...quote,replacementTotalMinor:'4000',additionalCollectionMinor:'0',
    manualRefundDueMinor:'1000'};
  assert.equal(blocker({quote:lower,draft:{...draft,collectedNowMinor:'0',collectionMethod:undefined}}),
    'G10_SPLIT_REFUND_WRITER_NOT_CERTIFIED');
  assert.equal(blocker({quote:{...lower,downgradeRefundWriterCertified:true},
    draft:{...draft,collectedNowMinor:'0',collectionMethod:undefined}}),
    'G10_SPLIT_REFUND_WRITER_NOT_CERTIFIED');
});

test('G10 mutation uses canonical payload and never injects purported executed refund',()=>{
  const body=g10AtomicBody(draft,quote);
  assert.equal(body.intent.expectedReplacementUnitPriceMinor,6000);
  assert.equal(body.intent.expectedReturnCreditBeforeMinor,'0');
  assert.equal(body.recordedManualRefundNowMinor,'0');
  assert.equal(body.returnRestockable,true);
});

test('G10 client posts one request with key; receipt recovery GET never mutates',async()=>{
  const before=globalThis.fetch;
  const requests:Array<{url:string;method:string;body?:string;key?:string}>=[];
  const key='g10_'+id(1).replaceAll('-','');
  globalThis.fetch=(async(url:RequestInfo|URL,options?:RequestInit)=>{
    requests.push({url:String(url),method:options?.method??'GET',
      body:typeof options?.body==='string'?options.body:undefined,
      key:new Headers(options?.headers).get('idempotency-key')??undefined});
    return Response.json(options?.method==='POST'?{
      originalInvoiceId:originalId,originalReturnEventId:id(6),
      replacementInvoiceId:id(7),internalCreditAppliedMinor:'5000',
      remainingCollectionMinor:'0',remainingRefundDueMinor:'0',
      recordedOnly:true,externalReversalExecuted:false,replayed:false
    }:{committed:false});
  }) as typeof fetch;
  try{
    const receipt=await postG10AtomicExchange(shopId,key,draft,quote);
    assert.equal(receipt.externalReversalExecuted,false);
    const lookup=await readG10CommittedReceipt(shopId,originalId,key);
    assert.deepEqual(lookup,{committed:false});
    assert.deepEqual(requests.map(r=>r.method),['POST','GET']);
    assert.equal(requests[0].key,key);
    assert.equal(JSON.parse(requests[0].body!).intent.originalInvoiceId,originalId);
  }finally{globalThis.fetch=before;}
});

test('G10 MUS profile preview invalidates old quote and forbids unintegrated pack posting',()=>{
  const sellingUnitId=id(10);
  const selected={...draft,replacementSellingUnitId:sellingUnitId};
  assert.notEqual(g10DraftFingerprint(selected),g10DraftFingerprint(draft));
  assert.equal(blocker({draft:selected}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({draft:selected,
    quotedDraftFingerprint:g10DraftFingerprint(selected),
    quote:{...quote,replacementSellingUnitId:sellingUnitId,postingAllowed:true}}),
    'G10_MUS_POST_WRITER_NOT_CERTIFIED');
  assert.equal(blocker({quote:{...quote,replacementSellingUnitId:sellingUnitId}}),
    'G10_REQUOTE_REQUIRED');
});
test('G10 quote transmits only authenticated IDs, quantities and inspection; never client money',async()=>{
  const previous=globalThis.fetch;
  const requests:Array<{url:string;method:string;body:string;credentials:string|undefined}>=[];
  globalThis.fetch=(async(url:RequestInfo|URL,opts?:RequestInit)=>{
    requests.push({url:String(url),method:String(opts?.method),
      body:String(opts?.body),credentials:opts?.credentials});
    return Response.json({...quote,replacementSellingUnitId:id(10),
      postingAllowed:false,reason:'G10_MUS_OR_SPLIT_WRITER_A00_PENDING'});
  }) as typeof fetch;
  try{
    const selected={...draft,replacementSellingUnitId:id(10)};
    const actual=await requestG10Quote(shopId,selected);
    assert.equal(actual.verified,true);
    assert.equal(actual.postingAllowed,false);
    assert.equal(requests[0].method,'POST');
    assert.equal(requests[0].credentials,'same-origin');
    assert.match(requests[0].url,/\/exchanges\/quote$/);
    const body=JSON.parse(requests[0].body);
    assert.equal(body.replacementSellingUnitId,id(10));
    assert.equal(body.returnRestockable,true);
    assert.equal(body.collectedNowMinor,undefined);
    assert.equal(body.expectedReplacementUnitPriceMinor,undefined);
    assert.equal(body.originalCOGSMinor,undefined);
    await assert.rejects(()=>requestG10Quote(shopId,{...draft,
      replacementSellingUnitId:'untrusted-unit'}),/G10_QUOTE_INPUT_INVALID/);
    assert.equal(requests.length,1);
  }finally{globalThis.fetch=previous;}
});
