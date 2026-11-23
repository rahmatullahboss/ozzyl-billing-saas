import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {
  executeAtomicExchangeInTx,ExchangeAtomicError,type ExistingExchangeWriterPorts
} from '../src/commerce/exchange-atomic-workflow.js';

const shop=randomUUID(),owner=randomUUID(),orig=randomUUID(),line=randomUUID(),
  replacementProduct=randomUUID(),returnId=randomUUID(),replacementId=randomUUID();
const actor={shopId:shop,id:owner,role:'OWNER',activeUntil:new Date('2099-01-01'),
  subscriptionMode:'ONGOING',subscriptionDisabledAt:null} as ShopActor;
const raw=(p:{credit?:string;price?:number;collected?:string;refund?:string}={})=>({
  intent:{
    originalInvoiceId:orig,originalInvoiceLineId:line,expectedReturnCreditBeforeMinor:'0',
    returnedQuantity:'2',replacementProductId:replacementProduct,
    replacementQuantity:'1',expectedReplacementUnitPriceMinor:p.price??6000,
    confirmed:true,reason:'Exchange inspected return'
  },
  collectedNowMinor:p.collected??'500',
  recordedManualRefundNowMinor:p.refund??'0',
  returnRestockable:true,originalReturnInspected:true
});
type StubRow={request_hash:string;response_json:unknown};
function harness(price=6000,credit='5000',override:{
  taxEnabled?:boolean;settlementCredit?:string;physicalPayout?:boolean;
  collectionEventIds?:string[];refundEventIds?:string[];
  failAt?:'RETURN'|'CHECKOUT'|'SETTLE'
}={}){
  const idem=new Map<string,StubRow>(),steps:string[]=[],audits:unknown[]=[];
  let txWrites=0;
  const tx={async query(sql:string,args:unknown[]=[]){
    const ok=(rows:any[])=>({rows,rowCount:rows.length});
    if(sql.includes('JOIN memberships m ON m.shop_id=s.id'))
      return ok([{role:'OWNER',active:true,active_until:new Date('2099-01-01'),
        subscription_mode:'ONGOING',subscription_disabled_at:null}]);
    if(sql.startsWith('INSERT INTO idempotency_keys')){
      if(idem.has(String(args[2])))return ok([]);
      idem.set(String(args[2]),{request_hash:String(args[3]),response_json:null});
      return ok([{idem_key:args[2]}]);
    }
    if(sql.startsWith('SELECT request_hash,response_json FROM idempotency_keys')){
      const v=idem.get(String(args[2]));
      return ok(v?[v]:[]);
    }
    if(sql.startsWith('UPDATE idempotency_keys SET response_json')){
      const v=idem.get(String(args[2]));if(!v)throw Error('missing idempotency');
      v.response_json=JSON.parse(String(args[3]));return ok([]);
    }
    if(sql.includes('FROM invoices i WHERE i.shop_id=$1 AND i.id=$2')){
      const isOriginal=args[1]===orig;
      const allocated=Math.min(price,Number(credit));
      const total=isOriginal?10000:price;
      const paid=isOriginal?10000:allocated+(price>allocated?500:0);
      return ok([{id:isOriginal?orig:replacementId,total_minor:String(total),
        paid_minor:String(paid),payment_sum:String(paid),
        legacy_credit:'0',partial_credit:isOriginal?credit:'0',
        refund_sum:isOriginal?credit:'0',status:'POSTED',
        tracked_order:true,delivery_stage:'FULFILLED'}]);
    }
    if(sql.includes('FROM g10_exchange_allocations a')){
      const value=String(Math.min(price,Number(credit)));
      return ok([{id:randomUUID(),allocated_minor:value,refund_minor:value,
        payment_minor:value,return_credit_minor:credit,actor_user_id:owner}]);
    }
    if(sql.includes("to_regclass('showroom_emi_plans')"))return ok([{installed:false}]);
    if(sql.includes('FROM showroom_emi_plans'))return ok([]);
    if(sql.startsWith('INSERT INTO audit_events')){
      txWrites++;audits.push(args[4]);return ok([]);
    }
    throw Error('Unexpected test SQL '+sql);
  }} as unknown as PoolClient;
  const ports:ExistingExchangeWriterPorts={
    async readLockedEvidence(){
      steps.push('LOCK');
      return {
        requestShopId:shop,originalShopId:shop,originalInvoiceId:orig,
        originalInvoiceLineId:line,originalStatus:'POSTED',originalPaidMinor:'10000',
        originalTotalMinor:'10000',originalCreditBeforeMinor:'0',originalRefundBeforeMinor:'0',
        originalUnitCode:'PCS',originalDeliveredBaseUnits:4,
        originalPreviouslyReturnedBaseUnits:0,originalReturnable:true,
        verifiedReturnedCreditMinor:credit,replacementShopId:shop,
        replacementProductId:replacementProduct,replacementActive:true,
        replacementUnitCode:'PCS',replacementUnitPriceMinor:price,
        replacementStockTracked:true,replacementAvailableBaseUnits:3,
        originalInvoiceLocked:true,replacementStockLocked:true,
        taxEnabled:override.taxEnabled??false,replacementCouponUnsupported:true
      };
    },
    async postOriginalReturn(){
      steps.push('RETURN');if(override.failAt==='RETURN')throw Error('RETURN_FAILED');
      return {returnEventId:returnId,originalInvoiceId:orig,creditMinor:credit};
    },
    async createReplacement(){
      steps.push('CHECKOUT');if(override.failAt==='CHECKOUT')throw Error('CHECKOUT_FAILED');
      return {replacementInvoiceId:replacementId,replacementTotalMinor:String(price)};
    },
    async settleThroughExistingWriters(_tx,_actor,params){
      steps.push('SETTLE');if(override.failAt==='SETTLE')throw Error('SETTLEMENT_FAILED');
      return {
        internalCreditAppliedMinor:override.settlementCredit??params.internalCreditMinor,
        collectedNowMinor:params.request.collectedNowMinor,
        recordedManualRefundNowMinor:params.request.recordedManualRefundNowMinor,
        collectionEventIds:override.collectionEventIds??(params.request.collectedNowMinor==='0'?[]:[randomUUID()]),
        refundEventIds:override.refundEventIds??(params.request.recordedManualRefundNowMinor==='0'?[]:[randomUUID()]),
        physicalCashPayoutId:override.physicalPayout?randomUUID():undefined,
        physicallyDisbursedCashMinor:override.physicalPayout?
          params.request.recordedManualRefundNowMinor:undefined
      };
    }
  };
  return {tx,ports,steps,audits,getTxWrites:()=>txWrites};
}
const key='agent06G10_'+randomUUID().replace(/-/g,'').slice(0,22);
async function run(h:ReturnType<typeof harness>,body:unknown,keyValue=key){
  const previous=process.env.OZZYL_G10_EXCHANGE_ENABLED;
  process.env.OZZYL_G10_EXCHANGE_ENABLED='true';
  try{return await executeAtomicExchangeInTx(h.tx,actor,body,keyValue,h.ports);}
  finally{if(previous===undefined)delete process.env.OZZYL_G10_EXCHANGE_ENABLED;
    else process.env.OZZYL_G10_EXCHANGE_ENABLED=previous;}
}

test('G10 same-transaction composer calls existing writers in strict order and computes partial collection',async()=>{
  const h=harness(),result=await run(h,raw());
  assert.deepEqual(h.steps,['LOCK','RETURN','CHECKOUT','SETTLE']);
  assert.equal(result.internalCreditAppliedMinor,'5000');
  assert.equal(result.remainingCollectionMinor,'500');
  assert.equal(result.remainingRefundDueMinor,'0');
  assert.equal(result.postingAllowed,false);
  assert.equal(result.recordedOnly,true);
  assert.equal(h.getTxWrites(),1);
});

test('G10 same-key exact replay skips all financial ports and duplicate audit',async()=>{
  const h=harness();
  const first=await run(h,raw()),second=await run(h,raw());
  assert.equal(first.replayed,false);assert.equal(second.replayed,true);
  assert.equal(h.steps.length,4);assert.equal(h.getTxWrites(),1);
  assert.equal(first.collectionEventIds.length,1);
  assert.deepEqual(second.collectionEventIds,first.collectionEventIds);
  assert.deepEqual(second.refundEventIds,[]);
});

test('G10 rejects missing, extra or duplicate collection and phantom refund evidence',async()=>{
  const event=randomUUID();
  for(const override of [{collectionEventIds:[]},{collectionEventIds:[event,event]},
    {refundEventIds:[event]}]){
    const h=harness(6000,'5000',override);
    await assert.rejects(run(h,raw()),/EXCHANGE_SETTLEMENT_POST_MISMATCH/);
    assert.equal(h.getTxWrites(),0);
  }
});

test('G10 same-key changed amount fails without a second posting',async()=>{
  const h=harness();await run(h,raw());
  await assert.rejects(run(h,raw({collected:'600'})),(e:unknown)=>(e as {code?:string})?.code==='IDEMPOTENCY_MISMATCH');
  assert.equal(h.steps.length,4);
});

test('same idempotency key cannot silently change owner-signed EMI terms',async()=>{
  const h=harness();await run(h,raw());
  const modified={...raw(),emi:{replacementAgreement:{frequency:'MONTHLY',
    firstDueOn:'2027-01-15',installmentCount:4,
    reason:'Original owner signed replacement schedule'}}};
  await assert.rejects(run(h,modified),(e:any)=>e.code==='IDEMPOTENCY_MISMATCH');
  assert.deepEqual(h.steps,['LOCK','RETURN','CHECKOUT','SETTLE']);
  assert.equal(h.getTxWrites(),1);
});

test('G10 refuses a recorded-only downgrade as physically disbursed',async()=>{
  const h=harness(4000,'5000');
  await assert.rejects(
    run(h,raw({price:4000,collected:'0',refund:'250'})),
    (e:unknown)=>(e as {code?:string})?.code==='EXCHANGE_SETTLEMENT_POST_MISMATCH'
  );
});

test('G10 accepts only matching physical cash payout evidence for downgrade',async()=>{
  const h=harness(4000,'5000',{physicalPayout:true});
  const body={
    ...raw({price:4000,collected:'0',refund:'1000'}),
    physicalCashShiftId:randomUUID(),
    ownerConfirmedPhysicalCashHandover:true,
    physicalCashRefundReference:'Owner physically paid'
  };
  const result=await run(h,body);
  assert.equal(result.manualRefundDueMinor,'1000');
  assert.equal(result.remainingRefundDueMinor,'0');
  assert.equal(result.internalCreditAppliedMinor,'4000');
  assert.equal(result.physicallyDisbursedCashMinor,'1000');
  assert.equal(result.recordedOnly,false);
  assert.equal(result.externalReversalExecuted,false);
});

test('G10 tax and unsupported coupon block before any financial port',async()=>{
  const h=harness(6000,'5000',{taxEnabled:true});
  await assert.rejects(run(h,raw()),/EXCHANGE_WRITER_LOCK_OR_POLICY_MISSING/);
  assert.deepEqual(h.steps,['LOCK']);
  await assert.rejects(run(harness(),{...raw(),intent:{...raw().intent},replacementCouponCode:'PROMO'}),/invalid|Invalid|expected|never/i);
});

test('G10 stale stock/price and overcollection fail before return writer',async()=>{
  const h=harness(6500);
  await assert.rejects(run(h,raw()),/EXCHANGE_STALE_PRICE/);
  assert.deepEqual(h.steps,['LOCK']);
  const full=harness(6000);
  await assert.rejects(run(full,raw({collected:'1001'})),(e:unknown)=>(e as {code?:string})?.code==='EXCHANGE_SETTLEMENT_MISMATCH');
  assert.deepEqual(full.steps,['LOCK']);
});

test('G10 posting disabled by default and missing concrete finance ports fail closed',async()=>{
  const before=process.env.OZZYL_G10_EXCHANGE_ENABLED;
  delete process.env.OZZYL_G10_EXCHANGE_ENABLED;
  await assert.rejects(executeAtomicExchangeInTx(harness().tx,actor,raw(),key,harness().ports),
    e=>e instanceof ExchangeAtomicError&&e.code==='EXCHANGE_NOT_ACTIVE');
  process.env.OZZYL_G10_EXCHANGE_ENABLED='true';
  await assert.rejects(executeAtomicExchangeInTx(harness().tx,actor,raw(),key,undefined),
    e=>e instanceof ExchangeAtomicError&&e.code==='EXCHANGE_FINANCIAL_PORT_UNAVAILABLE');
  if(before===undefined)delete process.env.OZZYL_G10_EXCHANGE_ENABLED;
  else process.env.OZZYL_G10_EXCHANGE_ENABLED=before;
});

test('G10 returns a hard error if any existing writer fails; caller must roll back the outer PG tx',async()=>{
  for(const failAt of ['RETURN','CHECKOUT','SETTLE'] as const){
    const h=harness(6000,'5000',{failAt});
    await assert.rejects(run(h,raw()),new RegExp(failAt==='CHECKOUT'?'CHECKOUT_FAILED':
      failAt==='SETTLE'?'SETTLEMENT_FAILED':'RETURN_FAILED'));
    assert.equal(h.getTxWrites(),0,'no success audit after a failed financial port');
  }
});

test('G10 rejects unverified credit-application result from financial writer',async()=>{
  const h=harness(6000,'5000',{settlementCredit:'4999'});
  await assert.rejects(run(h,raw()),/EXCHANGE_SETTLEMENT_POST_MISMATCH/);
  assert.equal(h.getTxWrites(),0);
});
