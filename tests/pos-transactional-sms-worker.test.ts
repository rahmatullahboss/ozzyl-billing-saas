import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {
  runPosSmsSandboxOnce,recordPosSmsVerifiedDelivery,
  reconcilePosSmsLeases,type SmsDependencies
} from '../src/pos-transactional-sms.js';
import type {SmsProviderOutcome} from '../shared/pos-transactional-sms.js';

const originalEnv={node:process.env.NODE_ENV,sandbox:process.env.POS_SMS_SANDBOX,
  hmac:process.env.POS_SMS_PHONE_HMAC_KEY};
process.env.NODE_ENV='test';
process.env.POS_SMS_SANDBOX='YES';
process.env.POS_SMS_PHONE_HMAC_KEY='local-sandbox-only-key-with-32-characters';

const phone='+8801712345678',shopId=randomUUID(),invoiceId=randomUUID(),customerId=randomUUID();
const account='fake-sandbox-approved-account',messageId='sandbox-message-001';
const phoneHash=createHmac('sha256',process.env.POS_SMS_PHONE_HMAC_KEY).update(phone).digest('hex');
const settings={enabled:true,language:'en',early_3_days:false,early_1_day:false,
  overdue_enabled:false,sender_identity:'FAKE',approved_provider_account:account,
  provider_approved_at:new Date(),sender_approved_at:new Date(),shop_authorized_at:new Date(),
  max_per_hour:10,max_per_day:100,monthly_cost_cap_minor:'500000',
  template_overrides:{}};
type Job={id:string;shop_id:string;invoice_id:string;customer_id:string;
  emi_plan_id:null;event_type:'SALE_CONFIRMED';source_key:string;dedupe_key:string;
  phone_sha256:string;language:'en';amount_minor:string;invoice_no:string;
  due_on:null;schedule_revision:null;installment_no:null;attempts:number;
  state:string;lease_token?:string|null;provider_account_ref?:string|null;
  provider_message_ref?:string|null};
const receiptKey=(account:string,id:string)=>account+':'+id;
function fakeStore(options?:{phone?:string;consent?:boolean;outcome?:SmsProviderOutcome;
  throws?:boolean}){
  const state:{job:Job;receipts:Map<string,{payload_digest:string;provider_status:string}>;calls:number;
    sendTexts:string[];attemptResults:string[];leaseFailures:number}={
    job:{id:randomUUID(),shop_id:shopId,invoice_id:invoiceId,customer_id:customerId,
      emi_plan_id:null,event_type:'SALE_CONFIRMED',source_key:'sale:'+invoiceId,
      dedupe_key:'a'.repeat(64),phone_sha256:phoneHash,language:'en',amount_minor:'12550',
      invoice_no:'1001',due_on:null,schedule_revision:null,installment_no:null,
      attempts:0,state:'QUEUED'},
    receipts:new Map(),calls:0,sendTexts:[],attemptResults:[],leaseFailures:0};
  const currentPhone=options?.phone??phone;
  const consent=options?.consent??true;
  const query=async (sql:string,args:unknown[]=[]):Promise<{rowCount:number;rows:any[]}>=>{
    const okay=(rows:any[])=>({rowCount:rows.length,rows});
    if(sql.includes('SELECT * FROM pos_sms_settings'))return okay([settings]);
    if(sql.includes('SELECT pg_advisory_xact_lock'))return okay([{}]);
    if(sql.includes('AS hourly'))return okay([{hourly:0,daily:0}]);
    if(sql.includes('AS cost,')&&sql.includes('AS unpriced'))return okay([{cost:'0',unpriced:0}]);
    if(sql.includes('FROM invoices i JOIN customers c')){
      assert.equal(args[0],shopId);
      assert.equal(args[1],invoiceId);
      return okay([{id:invoiceId,status:'POSTED',customer_id:customerId,
        total_minor:'12550',invoice_no:'1001',delivery_stage:'PENDING',
        tracked_order:true,phone:currentPhone,active:true,
        shop_name:'Sandbox Store',suppressed:!consent,consent_granted:consent}]);
    }
    if(sql.startsWith('SELECT *,to_char(due_on,'))return okay(
      ['QUEUED','RETRY'].includes(state.job.state)&&state.job.attempts<5?
        [state.job]:[]);
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=\'SUPPRESSED\'')){
      state.job.state='SUPPRESSED';return okay([]);
    }
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=\'LEASED\'')){
      state.job.state='LEASED';state.job.lease_token=args[2] as string;
      state.job.attempts++;
      return okay([{id:state.job.id}]);
    }
    if(sql.startsWith('SELECT attempts FROM pos_sms_outbox')){
      if(state.job.state!=='LEASED'||state.job.lease_token!==args[2]){
        state.leaseFailures++;return okay([]);
      }
      return okay([{attempts:state.job.attempts}]);
    }
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=$4,')){
      assert.equal(state.job.state,'LEASED');
      assert.equal(state.job.lease_token,args[2]);
      state.job.state=args[3] as string;
      state.job.lease_token=null;
      state.job.provider_account_ref=args[5] as string;
      state.job.provider_message_ref=args[6] as string|null;
      return okay([]);
    }
    if(sql.startsWith('INSERT INTO pos_sms_attempts')){
      state.attemptResults.push(String(args[3]));return okay([{}]);
    }
    if(sql.startsWith('SELECT id,state,provider_account_ref')){
      assert.equal(args[0],shopId);
      return okay(state.job.provider_message_ref===args[1]?[state.job]:[]);
    }
    if(sql.startsWith('INSERT INTO pos_sms_delivery_receipts')){
      const key=receiptKey(args[2] as string,args[3] as string);
      if(state.receipts.has(key))return okay([]);
      state.receipts.set(key,{payload_digest:args[4] as string,provider_status:args[5] as string});
      return okay([{id:randomUUID()}]);
    }
    if(sql.startsWith('SELECT payload_digest,provider_status FROM pos_sms_delivery_receipts')){
      const row=state.receipts.get(receiptKey(args[1] as string,args[2] as string));
      return okay(row?[row]:[]);
    }
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=\'DELIVERED\'')){
      state.job.state='DELIVERED';return okay([{}]);
    }
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=\'FAILED\'')){
      state.job.state='FAILED';return okay([{}]);
    }
    if(sql.startsWith('UPDATE pos_sms_outbox SET state=\'UNKNOWN_ACCEPTANCE\'')){
      if(state.job.state!=='LEASED')return okay([]);
      state.job.state='UNKNOWN_ACCEPTANCE';state.job.lease_token=null;
      return okay([{id:state.job.id,attempts:state.job.attempts}]);
    }
    throw new Error('Unmocked SQL: '+sql.slice(0,140));
  };
  const deps:SmsDependencies={
    scopedTx:async(_shop,action)=>{
      assert.equal(_shop,shopId,'Two-shop isolation');
      return action({query} as unknown as PoolClient);
    },
    readEmiPlan:async()=>{throw new Error('Not an EMI fixture');},
    issueInvoiceLink:async()=> 'https://billing.ozzyl.com/invoice/'+shopId+'#secure-test-token',
    adapter:{send:async input=>{
      assert.equal(input.shopId,shopId);
      assert.equal(input.idempotencyKey,state.job.dedupe_key);
      state.calls++;state.sendTexts.push(input.text);
      if(options?.throws)throw new Error('Provider timeout after possible acceptance');
      return options?.outcome??{kind:'ACCEPTED',providerMessageId:messageId};
    }},
    now:()=>new Date('2026-11-16T03:00:00Z')
  };
  return {state,deps,query};
}
test('sandbox provider acceptance is not delivered; repeat runner does not double-send',async()=>{
  const f=fakeStore();
  assert.deepEqual(await runPosSmsSandboxOnce(shopId,f.deps),
    {state:'ACCEPTED',jobId:f.state.job.id});
  assert.equal(f.state.job.state,'AWAITING_RECEIPT');
  assert.equal(f.state.calls,1);
  assert.equal(f.state.sendTexts[0].includes('https://billing.ozzyl.com/invoice/'),true);
  assert.deepEqual(await runPosSmsSandboxOnce(shopId,f.deps),{state:'EMPTY'});
  assert.equal(f.state.calls,1);
});
test('signed SENT acknowledgment is not delivered; duplicate DELIVERED is idempotent',async()=>{
  const f=fakeStore();
  await runPosSmsSandboxOnce(shopId,f.deps);
  const payload={shopId,providerAccountRef:account,providerMessageId:messageId,
    eventId:'signed-event-01',payloadDigest:'b'.repeat(64),
    verified:true as const,status:'SENT' as const};
  const sent=await f.deps.scopedTx(shopId,tx=>recordPosSmsVerifiedDelivery(tx,payload));
  assert.deepEqual(sent,{recorded:true,delivered:false});
  const delivered={...payload,eventId:'signed-event-02',payloadDigest:'c'.repeat(64),
    status:'DELIVERED' as const};
  const first=await f.deps.scopedTx(shopId,tx=>recordPosSmsVerifiedDelivery(tx,delivered));
  assert.deepEqual(first,{recorded:true,delivered:true});
  const second=await f.deps.scopedTx(shopId,tx=>recordPosSmsVerifiedDelivery(tx,delivered));
  assert.deepEqual(second,{recorded:false,delivered:true});
  assert.equal(f.state.receipts.size,2);
  assert.equal(f.state.job.state,'DELIVERED');
  await assert.rejects(()=>f.deps.scopedTx(shopId,tx=>recordPosSmsVerifiedDelivery(tx,{
    ...delivered,payloadDigest:'e'.repeat(64)})),/TAMPERED/);
});
test('explicitly suppressed customer and changed phone are not sent',async()=>{
  for(const f of [fakeStore({consent:false}),fakeStore({phone:'+8801912345678'})]){
    assert.deepEqual(await runPosSmsSandboxOnce(shopId,f.deps),{state:'EMPTY'});
    assert.equal(f.state.job.state,'SUPPRESSED');
    assert.equal(f.state.calls,0);
  }
});
test('retryable rejection gets bounded retry; definitive provider rejection fails',async()=>{
  const retry=fakeStore({outcome:{kind:'RETRYABLE_REJECTED',code:'RATE_LIMIT'}});
  const result=await runPosSmsSandboxOnce(shopId,retry.deps);
  assert.equal(result.state,'RETRY');
  assert.equal(retry.state.job.state,'RETRY');
  assert.deepEqual(retry.state.attemptResults,['RETRYABLE_REJECTED']);
  const definitive=fakeStore({outcome:{kind:'DEFINITIVE_REJECTED',code:'BAD_DESTINATION'}});
  assert.equal((await runPosSmsSandboxOnce(shopId,definitive.deps)).state,'FAILED');
  assert.equal(definitive.state.job.state,'FAILED');
});
test('ambiguous provider timeout is quarantined and cannot be resent automatically',async()=>{
  const f=fakeStore({throws:true});
  assert.equal((await runPosSmsSandboxOnce(shopId,f.deps)).state,'UNKNOWN_ACCEPTANCE');
  assert.deepEqual(await runPosSmsSandboxOnce(shopId,f.deps),{state:'EMPTY'});
  assert.equal(f.state.calls,1);
});
test('incorrectly asserted provider verification is rejected',async()=>{
  const f=fakeStore();
  await runPosSmsSandboxOnce(shopId,f.deps);
  await assert.rejects(()=>f.deps.scopedTx(shopId,tx=>recordPosSmsVerifiedDelivery(tx,{
    shopId,providerAccountRef:account,providerMessageId:messageId,
    eventId:'signed-event-03',payloadDigest:'f'.repeat(64),
    verified:false,status:'DELIVERED'
  })),/PROOF_REJECTED/);
});
test('sandbox worker is disabled outside explicit disposable test mode',async()=>{
  const f=fakeStore();
  const original=process.env.POS_SMS_SANDBOX;
  try{
    delete process.env.POS_SMS_SANDBOX;
    assert.deepEqual(await runPosSmsSandboxOnce(shopId,f.deps),{state:'DISABLED'});
  }finally{process.env.POS_SMS_SANDBOX=original;}
  assert.equal(f.state.calls,0);
});
process.on('exit',()=>{
  if(originalEnv.node===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=originalEnv.node;
  if(originalEnv.sandbox===undefined)delete process.env.POS_SMS_SANDBOX;
  else process.env.POS_SMS_SANDBOX=originalEnv.sandbox;
  if(originalEnv.hmac===undefined)delete process.env.POS_SMS_PHONE_HMAC_KEY;
  else process.env.POS_SMS_PHONE_HMAC_KEY=originalEnv.hmac;
});
