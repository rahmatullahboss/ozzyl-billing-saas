import test from 'node:test';
import assert from 'node:assert/strict';
import {
  g10DraftFingerprint,g10PostingBlocker,g10AtomicBody,
  postG10AtomicExchange,readG10CommittedReceipt,requestG10Quote,
  requestG10CashierHandoff,readG10OwnerHandoffs,g10DraftFromHandoff,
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

test('G10 exact serial requirements bind quote fingerprint and canonical POST',()=>{
  const serialQuote={...quote,serialRequirements:{original:true,replacement:true}};
  const selected={...draft,originalSerialNumbers:[' old-001 '],replacementSerialNumbers:['new-002']};
  const check=(d:G10ExchangeDraft)=>blocker({draft:d,quote:serialQuote,quotedDraftFingerprint:g10DraftFingerprint(d)});
  assert.equal(check(draft),'G10_SERIAL_EXACT_QUANTITY_REQUIRED');
  assert.equal(check(selected),null);
  assert.equal(blocker({draft:selected,quote:serialQuote}),'G10_REQUOTE_REQUIRED');
  assert.equal(check({...selected,replacementSerialNumbers:['OLD-001']}),'G10_SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT');
  assert.equal(check({...selected,replacementSerialNumbers:['NEW-002','NEW-002']}),'G10_SERIAL_EXACT_QUANTITY_REQUIRED');
  const body=g10AtomicBody(selected,serialQuote);
  assert.deepEqual(body.intent.originalSerialNumbers,['OLD-001']);
  assert.deepEqual(body.intent.replacementSerialNumbers,['NEW-002']);
});

test('G10 approved warranty replacement requires explicit terms, equal value, no cash and nonstock return',()=>{
  const wQuote={...quote,returnedCreditMinor:'5000',replacementTotalMinor:'5000',additionalCollectionMinor:'0',serialRequirements:{original:true,replacement:true}};
  const wDraft:G10ExchangeDraft={...draft,collectedNowMinor:'0',collectionMethod:undefined,returnRestockable:false,originalSerialNumbers:['OLD-001'],replacementSerialNumbers:['NEW-002'],warrantyReplacement:{claimId:id(9),coveragePolicy:'NEW_SALE_TERMS'}};
  const verify=(d:G10ExchangeDraft,q:G10ServerQuote=wQuote)=>blocker({draft:d,quote:q,quotedDraftFingerprint:g10DraftFingerprint(d)});
  assert.equal(verify(wDraft),null);
  assert.equal(verify({...wDraft,returnRestockable:true}),'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
  assert.equal(verify({...wDraft,collectedNowMinor:'1',collectionMethod:'CASH'}),'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
  assert.equal(verify(wDraft,{...wQuote,replacementTotalMinor:'6000',additionalCollectionMinor:'1000'}),'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
  const carry:G10ExchangeDraft={...wDraft,warrantyReplacement:{claimId:id(9),coveragePolicy:'REMAINING_ORIGINAL_TERMS'}};
  assert.equal(verify(carry),'G10_WARRANTY_CARRYOVER_SCHEMA_PENDING');
  assert.equal(verify(carry,{...wQuote,warrantyCarryoverReady:true}),null);
  assert.deepEqual(g10AtomicBody(carry,wQuote).intent.warrantyReplacement,carry.warrantyReplacement);
  assert.notEqual(g10DraftFingerprint(carry),g10DraftFingerprint(wDraft));
  assert.deepEqual(g10AtomicBody(wDraft,wQuote).intent.warrantyReplacement,wDraft.warrantyReplacement);
  assert.notEqual(g10DraftFingerprint(wDraft),g10DraftFingerprint({...wDraft,warrantyReplacement:undefined}));
});

test('G10 warranty substitute or upgrade requires explicit customer agreement and full difference',()=>{
 const q={...quote,serialRequirements:{original:true,replacement:true}};
 const w:G10ExchangeDraft={...draft,returnRestockable:false,originalSerialNumbers:['OLD-001'],replacementSerialNumbers:['NEW-002'],warrantyReplacement:{claimId:id(9),coveragePolicy:'NEW_SALE_TERMS'}};
 const check=(d:G10ExchangeDraft,serverQuote:G10ServerQuote=q)=>blocker({draft:d,quote:serverQuote,quotedDraftFingerprint:g10DraftFingerprint(d)});
 assert.equal(check(w),'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
 const agreed:G10ExchangeDraft={...w,warrantyReplacement:{claimId:id(9),coveragePolicy:'NEW_SALE_TERMS',customerAgreedSubstituteOrUpgrade:true}};
 assert.equal(check(agreed),null);
 assert.notEqual(g10DraftFingerprint(agreed),g10DraftFingerprint(w));
 assert.equal(check({...agreed,collectedNowMinor:'999'}),'G10_WARRANTY_SUBSTITUTION_FULL_DIFFERENCE_REQUIRED');
 assert.equal(check({...agreed,warrantyReplacement:{claimId:id(9),coveragePolicy:'REMAINING_ORIGINAL_TERMS',customerAgreedSubstituteOrUpgrade:true}},{...q,warrantyCarryoverReady:true}),'G10_WARRANTY_SUBSTITUTION_NEW_TERMS_REQUIRED');
 const lower={...q,manualRefundDueMinor:'1000',additionalCollectionMinor:'0',replacementTotalMinor:'4000'};
 const lowerDraft={...agreed,collectedNowMinor:'0',collectionMethod:undefined};
 assert.equal(check(lowerDraft,lower),'G10_SPLIT_REFUND_WRITER_NOT_CERTIFIED');
 assert.equal(check(lowerDraft,{...lower,downgradeRefundWriterCertified:true}),'G10_OWNER_PHYSICAL_CASH_HANDOVER_REQUIRED');
 assert.equal(check({...lowerDraft,physicalCashShiftId:id(11),ownerConfirmedPhysicalCashHandover:true,physicalCashRefundReference:'Observed refund'},{...lower,downgradeRefundWriterCertified:true}),null);
 assert.equal(g10AtomicBody(agreed,q).intent.warrantyReplacement?.customerAgreedSubstituteOrUpgrade,true);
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
    'G10_OWNER_PHYSICAL_CASH_HANDOVER_REQUIRED');
  const cashDraft={...draft,collectedNowMinor:'0',collectionMethod:undefined,
    physicalCashShiftId:id(11),physicalCashRefundReference:'Actual cash paid',
    ownerConfirmedPhysicalCashHandover:true};
  const certified={...lower,downgradeRefundWriterCertified:true,postingAllowed:true};
  assert.equal(blocker({quote:certified,draft:cashDraft}),null);
  const body=g10AtomicBody(cashDraft,certified);
  assert.equal(body.recordedManualRefundNowMinor,'1000');
  assert.equal(body.physicalCashShiftId,id(11));
  assert.equal(body.ownerConfirmedPhysicalCashHandover,true);
  assert.equal(body.physicalCashRefundReference,'Actual cash paid');
  assert.equal(blocker({quote:certified,draft:{...cashDraft,
    ownerConfirmedPhysicalCashHandover:false}}),
    'G10_OWNER_PHYSICAL_CASH_HANDOVER_REQUIRED');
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
test('Exact physical pack identities invalidate quote, travel only in advisory request and cannot be stripped into a legacy mutation',async()=>{
  const exact={...draft,originalPhysicalPackIds:[id(20)],replacementPhysicalPackIds:[id(21)]};
  assert.notEqual(g10DraftFingerprint(exact),g10DraftFingerprint(draft));
  assert.equal(blocker({draft:exact}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({draft:exact,quotedDraftFingerprint:g10DraftFingerprint(exact)}),'G10_PACK_POST_WRITER_NOT_CERTIFIED');
  assert.throws(()=>g10AtomicBody(exact,quote),(e:any)=>e.code==='G10_PACK_POST_WRITER_NOT_CERTIFIED');
  const previous=globalThis.fetch;let sent:any;
  globalThis.fetch=(async(_url,opts)=>{sent=JSON.parse(String(opts?.body));return Response.json({...quote,postingAllowed:false});}) as typeof fetch;
  try{
    await requestG10Quote(shopId,exact);
    assert.deepEqual(sent.originalPhysicalPackIds,[id(20)]);assert.deepEqual(sent.replacementPhysicalPackIds,[id(21)]);
    await assert.rejects(()=>requestG10Quote(shopId,{...exact,replacementPhysicalPackIds:[id(21),id(21)]}),(e:any)=>e.code==='G10_QUOTE_INPUT_INVALID');
  }finally{globalThis.fetch=previous;}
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

test('owner-signed EMI terms change receipt identity and travel only in canonical exchange POST',()=>{
  const signed={frequency:'MONTHLY' as const,firstDueOn:'2027-01-15',
    installmentCount:4,reason:'Owner approved replacement terms'};
  const withEmi:G10ExchangeDraft={...draft,emi:{replacementAgreement:signed}};
  assert.notEqual(g10DraftFingerprint(withEmi),g10DraftFingerprint(draft));
  assert.equal(blocker({draft:withEmi}),'G10_REQUOTE_REQUIRED');
  assert.equal(blocker({draft:withEmi,quotedDraftFingerprint:g10DraftFingerprint(withEmi)}),null);
  assert.deepEqual(g10AtomicBody(withEmi,quote).emi,{replacementAgreement:signed});
  for(const bad of [
    {...signed,firstDueOn:'tomorrow'},
    {...signed,installmentCount:61},
    {...signed,reason:'short'}
  ]){
    const invalid:G10ExchangeDraft={...draft,emi:{replacementAgreement:bad}};
    assert.equal(blocker({draft:invalid,quotedDraftFingerprint:g10DraftFingerprint(invalid)}),
      'G10_EMI_SIGNED_TERMS_REQUIRED');
  }
});

test('G10 cashier handoff is idempotent audit request, not an exchange approval',async()=>{
  const previous=globalThis.fetch;
  const events:Array<{url:string;method:string;body?:string;key?:string;csrf?:string}>=[];
  globalThis.fetch=(async(url:RequestInfo|URL,opts?:RequestInit)=>{
    events.push({url:String(url),method:opts?.method??'GET',
      key:new Headers(opts?.headers).get('idempotency-key')??undefined,
      csrf:new Headers(opts?.headers).get('x-ozzyl-client')??undefined,
      body:typeof opts?.body==='string'?opts.body:undefined});
    return Response.json({requestId:id(7),originalInvoiceId:originalId,
      reviewState:'AWAITING_OWNER_REQUOTE',approvalGranted:false,
      exchangePosted:false,replayed:false},{status:201});
  }) as typeof fetch;
  try{
    const receipt=await requestG10CashierHandoff(shopId,
      'cashier_g10_handoff_'+id(8).replaceAll('-',''),draft);
    assert.equal(receipt.approvalGranted,false);
    assert.equal(receipt.exchangePosted,false);
    assert.equal(events[0].method,'POST');
    assert.equal(events[0].csrf,'1');
    assert.ok(events[0].key);
    assert.match(events[0].url,/\/exchanges\/handoffs$/);
    const posted=JSON.parse(events[0].body!);
    assert.equal(posted.originalInvoiceId,originalId);
    assert.equal(posted.collectedNowMinor,undefined);
    assert.equal(posted.collectionMethod,undefined);
    assert.equal(posted.originalReturnInspected,true);
  }finally{globalThis.fetch=previous;}
});
test('G10 owner inbox is read-only; audit request can only prefill, must re-quote',async()=>{
  const previous=globalThis.fetch;
  const handoff={requestId:id(7),cashierUserId:id(8),originalInvoiceId:originalId,
    submittedAt:'2026-11-16T04:00:00.000Z',
    payload:{...draft,approval:'NONE',requiresFreshOwnerQuote:true},
    approvalGranted:false as const,requiresFreshOwnerQuote:true as const};
  globalThis.fetch=(async()=>{
    return Response.json({requests:[handoff]});
  }) as typeof fetch;
  try{
    const inbox=await readG10OwnerHandoffs(shopId);
    assert.equal(inbox.length,1);
    const loaded=g10DraftFromHandoff(inbox[0]);
    assert.equal(loaded.originalInvoiceId,originalId);
    assert.equal(loaded.collectedNowMinor,'0');
    assert.equal(loaded.collectionMethod,undefined);
    assert.equal(blocker({draft:loaded,quote:null}),'G10_REQUOTE_REQUIRED');
    assert.throws(()=>g10DraftFromHandoff({...handoff,
      payload:{...draft,originalInvoiceId:id(99)}}),
      /G10_UNTRUSTED_HANDOFF/);
  }finally{globalThis.fetch=previous;}
});
