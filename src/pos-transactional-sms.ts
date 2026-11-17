/**
 * POS-SMS-04 isolated durable transactional outbox. No G11 campaign writes,
 * HTTP registration, global cron, migration manifest edit, or live gateway.
 * A00 wires hooks into the canonical invoice/payment transaction and registers
 * the scheduler after POS-EMI-01 + POS-INVOICE-03 are merged.
 */
import {createHmac,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {readEmiPlan} from './showroom-emi-repository.js';
import {
  calendarDaysBetween,dhakaDate,isTransactionalSmsEvent,normalizedBdPhone,
  reminderStillEligible,renderTransactionalSms,retryDelaySeconds,smsDedupeKey,
  type SmsLanguage,type SmsProviderOutcome,type TransactionalSmsEvent,
  type VerifiedDelivery
} from '../shared/pos-transactional-sms.js';

type Tx=PoolClient;
type ScopedTx=<T>(shopId:string,fn:(tx:Tx)=>Promise<T>)=>Promise<T>;
export type SmsAdapter={send(input:Readonly<{
  shopId:string;accountRef:string;sender:string;to:string;text:string;
  idempotencyKey:string
}>):Promise<SmsProviderOutcome>};
export interface EmiSnapshot {
  revisionNo:number;
  planStatus:string;
  effectiveStatus:string;
  remainingMinor:number;
  finances:{invoiceStatus:string;remainingDueMinor:number;returnCreditMinor:number;
    refundMinor:number};
  installments:{installmentNo:number;dueOn:string;remainingMinor:number}[];
}
export interface SmsDependencies {
  scopedTx:ScopedTx;
  readEmiPlan:(tx:Tx,shopId:string,planId:string,asOf:string)=>Promise<EmiSnapshot>;
  /** Issue a non-revoking POS-INVOICE-03 token, store its hash only, return URL
   * in memory. MUST execute inside this transaction; never persist plaintext. */
  issueInvoiceLink:(tx:Tx,shopId:string,invoiceId:string)=>Promise<string>;
  adapter:SmsAdapter;
  now?:()=>Date;
}
type SmsSettings={enabled:boolean;language:SmsLanguage;early_3_days:boolean;
  early_1_day:boolean;overdue_enabled:boolean;sender_identity:string|null;
  approved_provider_account:string|null;provider_approved_at:Date|null;
  sender_approved_at:Date|null;shop_authorized_at:Date|null;
  max_per_hour:number;max_per_day:number;monthly_cost_cap_minor:string;
  template_overrides:Record<string,unknown>};
type Job={id:string;shop_id:string;invoice_id:string;customer_id:string;
  emi_plan_id:string|null;event_type:TransactionalSmsEvent;source_key:string;
  dedupe_key:string;phone_sha256:string;language:SmsLanguage;
  amount_minor:string;invoice_no:string;due_on:string|null;
  schedule_revision:number|null;installment_no:number|null;
  attempts:number;state:string};
const HASH=/^[a-f0-9]{64}$/;
function digestPhone(phone:string):string{
  const normal=normalizedBdPhone(phone);
  if(!normal)throw new Error('SMS_INVALID_PHONE');
  const secret=process.env.POS_SMS_PHONE_HMAC_KEY;
  if(!secret||Buffer.byteLength(secret,'utf8')<32)throw new Error('SMS_PHONE_HMAC_NOT_CONFIGURED');
  return createHmac('sha256',secret).update(normal).digest('hex');
}
function isApproved(s:SmsSettings|null|undefined):s is SmsSettings{
  return !!(s?.enabled&&s.sender_identity?.trim()&&s.approved_provider_account?.trim()&&
    s.provider_approved_at&&s.sender_approved_at&&s.shop_authorized_at);
}
async function settings(tx:Tx,shopId:string):Promise<SmsSettings|null>{
  const r=await tx.query('SELECT * FROM pos_sms_settings WHERE shop_id=$1',[shopId]);
  return (r.rows[0]??null) as SmsSettings|null;
}
async function eligibleCustomer(tx:Tx,shopId:string,invoiceId:string){
  const r=await tx.query(
    'SELECT i.id,i.status,i.customer_id,i.total_minor::text,i.invoice_no::text,'+
    'i.delivery_stage,i.tracked_order,c.phone,c.active,s.name AS shop_name,'+
    'COALESCE(p.suppressed,true) AS suppressed,'+
    'COALESCE(p.consent_granted,false) AS consent_granted '+
    'FROM invoices i JOIN customers c ON c.shop_id=i.shop_id AND c.id=i.customer_id '+
    'JOIN pos_sms_shop_identity s ON s.id=i.shop_id '+
    'LEFT JOIN pos_sms_suppressions p ON p.shop_id=i.shop_id AND p.customer_id=c.id '+
    'WHERE i.shop_id=$1 AND i.id=$2',[shopId,invoiceId]);
  return r.rows[0]??null;
}
export async function enqueuePosSmsEvent(tx:Tx,input:Readonly<{
  shopId:string;invoiceId:string;event:TransactionalSmsEvent;sourceKey:string;
  amountMinor?:string|number|bigint;emiPlanId?:string;revision?:number;
  installmentNo?:number;dueOn?:string
}>):Promise<boolean>{
  if(!isTransactionalSmsEvent(input.event))throw new Error('SMS_UNKNOWN_EVENT');
  const cfg=await settings(tx,input.shopId);
  if(!isApproved(cfg))return false;
  const i=await eligibleCustomer(tx,input.shopId,input.invoiceId);
  if(!i||i.status!=='POSTED'||i.delivery_stage==='CANCELLED'||
    !i.active||i.suppressed||!i.consent_granted||
    !normalizedBdPhone(i.phone))return false;
  const isEmi=input.event.startsWith('EMI_')&&input.event!=='EMI_COMPLETED';
  if(isEmi&&(!input.emiPlanId||!input.revision||!input.installmentNo||!input.dueOn))
    throw new Error('SMS_EMI_EVIDENCE_REQUIRED');
  if(!isEmi&&(input.emiPlanId||input.revision||input.installmentNo||input.dueOn))
    throw new Error('SMS_UNEXPECTED_EMI_EVIDENCE');
  const amount=BigInt(input.amountMinor??i.total_minor);
  if(amount<0n||amount>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('SMS_INVALID_AMOUNT');
  const source=input.sourceKey.trim();
  if(!source||source.length>200)throw new Error('SMS_INVALID_SOURCE');
  const dedupe=smsDedupeKey([input.shopId,input.invoiceId,input.event,source]);
  const r=await tx.query(
    'INSERT INTO pos_sms_outbox(shop_id,invoice_id,customer_id,emi_plan_id,'+
    'schedule_revision,installment_no,due_on,event_type,source_key,dedupe_key,'+
    'phone_sha256,language,amount_minor,invoice_no) '+
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) '+
    'ON CONFLICT(shop_id,dedupe_key) DO NOTHING RETURNING id',
    [input.shopId,input.invoiceId,i.customer_id,input.emiPlanId??null,
      input.revision??null,input.installmentNo??null,input.dueOn??null,
      input.event,source,dedupe,digestPhone(i.phone),cfg.language,
      amount.toString(),String(i.invoice_no)]);
  return r.rowCount===1;
}
/** Invoke immediately after POSTED invoice persistence in the SAME transaction. */
export async function enqueueSaleConfirmation(tx:Tx,shopId:string,invoiceId:string){
  return enqueuePosSmsEvent(tx,{shopId,invoiceId,event:'SALE_CONFIRMED',
    sourceKey:'sale:'+invoiceId});
}
/** Invoke from canonical invoice_payments insert transaction, never from UI. */
export async function enqueuePaymentReceipt(tx:Tx,shopId:string,
  invoiceId:string,paymentId:string){
  const p=await tx.query('SELECT amount_minor::text,method FROM invoice_payments '+
    'WHERE shop_id=$1 AND invoice_id=$2 AND id=$3',
    [shopId,invoiceId,paymentId]);
  if(!p.rowCount||p.rows[0].method==='EXCHANGE_CREDIT')return false;
  return enqueuePosSmsEvent(tx,{shopId,invoiceId,event:'PAYMENT_RECEIVED',
    sourceKey:'payment:'+paymentId,amountMinor:p.rows[0].amount_minor});
}
/** Invoke after canonical settlement reconciliation, within payment transaction. */
export async function enqueueEmiCompletion(tx:Tx,shopId:string,invoiceId:string,
  planId:string,revision:number,settled:boolean){
  if(!settled)return false;
  return enqueuePosSmsEvent(tx,{shopId,invoiceId,event:'EMI_COMPLETED',
    sourceKey:'settled:'+planId+':'+revision,amountMinor:0});
}
/** Called only by canonical collection routes, in the SAME payment transaction.
 * No independent money writer or premature completion SMS.
 */
export async function enqueuePostCollectionNotifications(
  tx:Tx,shopId:string,invoiceId:string,paymentId:string
):Promise<{paymentQueued:boolean;completionQueued:boolean}>{
  const paymentQueued=await enqueuePaymentReceipt(tx,shopId,invoiceId,paymentId);
  const existing=await tx.query(
    "SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE' "+
    "ORDER BY created_at DESC LIMIT 1",
    [shopId,invoiceId]);
  if(!existing.rowCount)return {paymentQueued,completionQueued:false};
  const detail=await readEmiPlan(tx,shopId,existing.rows[0].id);
  const eligible=detail.effectiveStatus==='SETTLED'&&
    detail.planStatus==='ACTIVE'&&detail.finances.remainingDueMinor===0&&
    detail.finances.invoiceStatus==='POSTED'&&
    detail.finances.returnCreditMinor===0&&detail.finances.refundMinor===0;
  const completionQueued=eligible?await enqueueEmiCompletion(
    tx,shopId,invoiceId,detail.planId,detail.revisionNo,true):false;
  return {paymentQueued,completionQueued};
}
/** Once per shop per Dhaka date; caller supplies a trusted tenant-scoped Tx.
 * The existing scheduler should call this, not a parallel always-on timer.
 */
export async function schedulePosEmiReminders(tx:Tx,shopId:string,
  readEmi:SmsDependencies['readEmiPlan'],now=new Date()):Promise<number>{
  const cfg=await settings(tx,shopId);
  if(!isApproved(cfg))return 0;
  const today=dhakaDate(now);
  const q=await tx.query(
    'SELECT p.id AS plan_id,p.invoice_id,p.current_revision,'+
    'x.installment_no,to_char(x.due_on,\'YYYY-MM-DD\') AS due_on '+
    'FROM showroom_emi_plans p JOIN showroom_emi_installments x '+
    'ON x.shop_id=p.shop_id AND x.plan_id=p.id '+
    'AND x.revision_no=p.current_revision '+
    'WHERE p.shop_id=$1 AND p.status=\'ACTIVE\' '+
    'AND x.due_on BETWEEN ($2::date-interval \'1 day\') '+
    'AND ($2::date+interval \'3 days\') '+
    'ORDER BY x.due_on,p.id,x.installment_no LIMIT 500',
    [shopId,today]);
  let queued=0;
  for(const entry of q.rows){
    const days=calendarDaysBetween(today,entry.due_on);
    const event:TransactionalSmsEvent|null=
      days===0?'EMI_DUE':days===3&&cfg.early_3_days?'EMI_EARLY_3':
      days===1&&cfg.early_1_day?'EMI_EARLY_1':
      days===-1&&cfg.overdue_enabled?'EMI_OVERDUE':null;
    if(!event)continue;
    const d=await readEmi(tx,shopId,entry.plan_id,today);
    const part=d.installments.find(x=>x.installmentNo===Number(entry.installment_no));
    if(!part||d.revisionNo!==Number(entry.current_revision)||
      d.effectiveStatus!=='ACTIVE'||d.planStatus!=='ACTIVE'||
      d.finances.invoiceStatus!=='POSTED'||d.finances.remainingDueMinor<=0||
      d.finances.returnCreditMinor!==0||d.finances.refundMinor!==0||
      part.remainingMinor<=0||part.dueOn!==entry.due_on)continue;
    if(await enqueuePosSmsEvent(tx,{shopId,invoiceId:entry.invoice_id,event,
      sourceKey:[entry.plan_id,d.revisionNo,part.installmentNo,entry.due_on].join(':'),
      emiPlanId:entry.plan_id,revision:d.revisionNo,
      installmentNo:part.installmentNo,dueOn:part.dueOn,
      amountMinor:part.remainingMinor}))queued++;
  }
  return queued;
}
type Lease={token:string;job:Job;to:string;text:string;sender:string;account:string};
async function claim(tx:Tx,shopId:string,deps:SmsDependencies,now:Date):Promise<Lease|null>{
  const cfg=await settings(tx,shopId);
  if(!isApproved(cfg))return null;
  // Serialize per-shop dispatch budget decisions across parallel workers.
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
    ['POS_SMS_DISPATCH',shopId]);
  const usage=await tx.query(
    'SELECT COUNT(*) FILTER (WHERE accepted_at>clock_timestamp()-interval \'1 hour\''+
    ' OR state=\'LEASED\')::int AS hourly,'+
    'COUNT(*) FILTER (WHERE accepted_at>clock_timestamp()-interval \'1 day\''+
    ' OR state=\'LEASED\')::int AS daily '+
    'FROM pos_sms_outbox WHERE shop_id=$1',[shopId]);
  if(Number(usage.rows[0]?.hourly??0)>=cfg.max_per_hour||
    Number(usage.rows[0]?.daily??0)>=cfg.max_per_day)return null;
  // Cost is only proven from signed provider evidence. A zero cap blocks sending.
  // Actual billed rate/segments must be reconciled; unknown costs are NOT zero.
  const cap=BigInt(cfg.monthly_cost_cap_minor);
  if(cap<=0n)return null;
  const period=dhakaDate(now).slice(0,7);
  const charges=await tx.query(
    'SELECT COALESCE(SUM(actual_cost_minor),0)::text AS cost,'+
    'COUNT(*) FILTER (WHERE actual_cost_minor IS NULL AND '+
    'state IN (\'AWAITING_RECEIPT\',\'DELIVERED\'))::int AS unpriced '+
    'FROM pos_sms_outbox WHERE shop_id=$1 '+
    'AND to_char(created_at AT TIME ZONE \'Asia/Dhaka\',\'YYYY-MM\')=$2',
    [shopId,period]);
  if(Number(charges.rows[0]?.unpriced??0)>0||
    BigInt(charges.rows[0]?.cost??'0')>=cap)return null;
  const q=await tx.query(
    'SELECT *,to_char(due_on,\'YYYY-MM-DD\') AS due_on FROM pos_sms_outbox '+
    'WHERE shop_id=$1 AND state IN (\'QUEUED\',\'RETRY\') '+
    'AND attempts<5 AND next_attempt_at<=clock_timestamp() '+
    'ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED',[shopId]);
  const job=q.rows[0] as Job|undefined;
  if(!job)return null;
  const i=await eligibleCustomer(tx,shopId,job.invoice_id);
  let reason:string|null=!i?'NO_CUSTOMER':
    i.status!=='POSTED'?'INVOICE_INACTIVE':
    i.customer_id!==job.customer_id?'CUSTOMER_REASSIGNED':
    i.delivery_stage==='CANCELLED'?'DELIVERY_CANCELLED':
    !i.active||i.suppressed||!i.consent_granted?'RECIPIENT_SUPPRESSED':
    !normalizedBdPhone(i.phone)||digestPhone(i.phone)!==job.phone_sha256?
      'PHONE_CHANGED':null;
  let amount=BigInt(job.amount_minor);
  if(!reason&&job.emi_plan_id){
    const d=await deps.readEmiPlan(tx,shopId,job.emi_plan_id,dhakaDate(now));
    const part=d.installments.find(x=>x.installmentNo===job.installment_no);
    const valid=reminderStillEligible({
      invoiceStatus:d.finances.invoiceStatus,deliveryStage:i.delivery_stage,
      planStatus:d.planStatus,effectiveStatus:d.effectiveStatus,
      revision:Number(job.schedule_revision),currentRevision:d.revisionNo,
      installmentRemainingMinor:part?.remainingMinor??0,
      invoiceRemainingMinor:d.finances.remainingDueMinor,
      hasReturnsOrRefunds:d.finances.returnCreditMinor>0||d.finances.refundMinor>0,
      customerActive:i.active,transactionAllowed:!i.suppressed&&i.consent_granted,
      phoneAtSend:i.phone,phoneAtQueue:i.phone
    });
    if(!valid||part?.dueOn!==String(job.due_on).slice(0,10))
      reason='EMI_NO_LONGER_DUE';
    else amount=BigInt(part!.remainingMinor);
  }
  if(reason){
    await tx.query('UPDATE pos_sms_outbox SET state=\'SUPPRESSED\',completed_at=now(),'+
      'updated_at=now(),last_error_code=$3 WHERE shop_id=$1 AND id=$2',
      [shopId,job.id,reason]);
    return null;
  }
  // No provider call inside DB Tx. Link capability is freshly minted in memory
  // through POS-INVOICE-03; no URL or plaintext token stored on this outbox.
  const url=await deps.issueInvoiceLink(tx,shopId,job.invoice_id);
  const overrides=cfg.template_overrides;
  const template=typeof overrides?.[job.language+':'+job.event_type]==='string'?
    overrides[job.language+':'+job.event_type] as string:undefined;
  const text=renderTransactionalSms(job.event_type,job.language,{
    shopName:String(i.shop_name),invoiceNo:String(i.invoice_no),
    amountMinor:amount,dueDate:job.due_on?String(job.due_on).slice(0,10):undefined,
    invoiceUrl:url
  },template);
  const token=randomUUID();
  const leased=await tx.query(
    'UPDATE pos_sms_outbox SET state=\'LEASED\',lease_token=$3,'+
    'lease_until=clock_timestamp()+interval \'120 seconds\','+
    'attempts=attempts+1,updated_at=now() WHERE shop_id=$1 AND id=$2 '+
    'AND state IN (\'QUEUED\',\'RETRY\') RETURNING id',[shopId,job.id,token]);
  if(leased.rowCount!==1)return null;
  return {token,job:{...job,attempts:job.attempts+1},
    to:normalizedBdPhone(i.phone)!,text,sender:cfg.sender_identity!,
    account:cfg.approved_provider_account!};
}
export async function runPosSmsSandboxOnce(shopId:string,deps:SmsDependencies):Promise<
  {state:'DISABLED'|'EMPTY'|'ACCEPTED'|'RETRY'|'FAILED'|'UNKNOWN_ACCEPTANCE';jobId?:string}
>{
  // Safety: there is intentionally no live adapter activation in this branch.
  if(process.env.NODE_ENV!=='test'||process.env.POS_SMS_SANDBOX!=='YES')
    return {state:'DISABLED'};
  const now=deps.now?.()??new Date();
  const lease=await deps.scopedTx(shopId,tx=>claim(tx,shopId,deps,now));
  if(!lease)return {state:'EMPTY'};
  let result:SmsProviderOutcome;
  try{
    result=await deps.adapter.send({shopId,accountRef:lease.account,
      sender:lease.sender,to:lease.to,text:lease.text,
      idempotencyKey:lease.job.dedupe_key});
  }catch{
    // Any network/transport exception might happen AFTER provider acceptance.
    result={kind:'UNKNOWN_ACCEPTANCE',code:'TRANSPORT_AMBIGUOUS'};
  }
  return deps.scopedTx(shopId,async tx=>{
    const lock=await tx.query('SELECT attempts FROM pos_sms_outbox '+
      'WHERE shop_id=$1 AND id=$2 AND lease_token=$3 AND state=\'LEASED\' FOR UPDATE',
      [shopId,lease.job.id,lease.token]);
    if(lock.rowCount!==1)throw new Error('SMS_LEASE_FENCING_FAILED');
    const attempts=Number(lock.rows[0].attempts);
    if(result.kind==='ACCEPTED'&&!result.providerMessageId.trim())
      result={kind:'UNKNOWN_ACCEPTANCE',code:'MISSING_PROVIDER_MESSAGE_ID'};
    const retry=result.kind==='RETRYABLE_REJECTED'&&attempts<5;
    const state=result.kind==='ACCEPTED'?'AWAITING_RECEIPT':
      retry?'RETRY':result.kind==='UNKNOWN_ACCEPTANCE'?'UNKNOWN_ACCEPTANCE':'FAILED';
    const code=result.kind==='ACCEPTED'?'ACCEPTED':result.code.slice(0,80);
    await tx.query(
      'UPDATE pos_sms_outbox SET state=$4,lease_token=NULL,lease_until=NULL,'+
      'last_error_code=$5,provider_account_ref=$6,provider_message_ref=$7,'+
      'accepted_at=CASE WHEN $4=\'AWAITING_RECEIPT\' THEN now() ELSE accepted_at END,'+
      'completed_at=CASE WHEN $4 IN (\'FAILED\',\'UNKNOWN_ACCEPTANCE\') THEN now() ELSE NULL END,'+
      'next_attempt_at=clock_timestamp()+($8::int*interval \'1 second\'),updated_at=now() '+
      'WHERE shop_id=$1 AND id=$2 AND lease_token=$3',
      [shopId,lease.job.id,lease.token,state,code,lease.account,
        result.kind==='ACCEPTED'?result.providerMessageId:null,
        retry?retryDelaySeconds(attempts):0]);
    await tx.query('INSERT INTO pos_sms_attempts(shop_id,job_id,attempt,result,code) '+
      'VALUES($1,$2,$3,$4,$5)',
      [shopId,lease.job.id,attempts,result.kind,code]);
    return {state:state==='AWAITING_RECEIPT'?'ACCEPTED':
      state==='UNKNOWN_ACCEPTANCE'?'UNKNOWN_ACCEPTANCE':
      state==='RETRY'?'RETRY':'FAILED',jobId:lease.job.id};
  });
}
/** Expired leases are ambiguous: never automatically replay a possibly sent SMS. */
export async function reconcilePosSmsLeases(tx:Tx,shopId:string):Promise<number>{
  const r=await tx.query(
    'UPDATE pos_sms_outbox SET state=\'UNKNOWN_ACCEPTANCE\',lease_token=NULL,'+
    'lease_until=NULL,last_error_code=\'LEASE_EXPIRED_UNKNOWN\',completed_at=now(),'+
    'updated_at=now() WHERE shop_id=$1 AND state=\'LEASED\' '+
    'AND lease_until<clock_timestamp() RETURNING id,attempts',[shopId]);
  for(const row of r.rows)await tx.query(
    'INSERT INTO pos_sms_attempts(shop_id,job_id,attempt,result,code) '+
    'VALUES($1,$2,$3,\'LEASE_EXPIRED\',\'LEASE_EXPIRED_UNKNOWN\') '+
    'ON CONFLICT(shop_id,job_id,attempt) DO NOTHING',
    [shopId,row.id,row.attempts]);
  return r.rowCount??0;
}
/** Only call AFTER existing G11 SMS webhook HMAC verification or another
 * approved provider's independently verified signature + account binding.
 * HTTP payloads may never claim verified=true without cryptographic proof.
 */
export async function recordPosSmsVerifiedDelivery(tx:Tx,input:Readonly<{
  shopId:string;providerAccountRef:string;providerMessageId:string;
  eventId:string;payloadDigest:string;status:VerifiedDelivery;
  verified:boolean;costMinor?:number
}>):Promise<{recorded:boolean;delivered:boolean}>{
  if(input.verified!==true||!HASH.test(input.payloadDigest)||
    !input.eventId||input.eventId.length>200||!input.providerMessageId||
    input.costMinor!==undefined&&(!Number.isSafeInteger(input.costMinor)||input.costMinor<0))
    throw new Error('SMS_PROVIDER_PROOF_REJECTED');
  const cfg=await settings(tx,input.shopId);
  if(!isApproved(cfg)||cfg.approved_provider_account!==input.providerAccountRef)
    throw new Error('SMS_PROVIDER_ACCOUNT_UNBOUND');
  const q=await tx.query('SELECT id,state,provider_account_ref '+
    'FROM pos_sms_outbox WHERE shop_id=$1 AND provider_message_ref=$2 FOR UPDATE',
    [input.shopId,input.providerMessageId]);
  const job=q.rows[0];
  if(!job)return {recorded:false,delivered:false};
  if(job.provider_account_ref!==input.providerAccountRef)throw new Error('SMS_PROVIDER_MISMATCH');
  const r=await tx.query(
    'INSERT INTO pos_sms_delivery_receipts(shop_id,job_id,provider_account_ref,'+
    'provider_event_id,payload_digest,provider_status,signature_verified,cost_minor) '+
    'VALUES($1,$2,$3,$4,$5,$6,true,$7) '+
    'ON CONFLICT(shop_id,provider_account_ref,provider_event_id) DO NOTHING RETURNING id',
    [input.shopId,job.id,input.providerAccountRef,input.eventId,input.payloadDigest,
      input.status,input.costMinor??null]);
  if(!r.rowCount){
    const prev=await tx.query('SELECT payload_digest,provider_status FROM pos_sms_delivery_receipts '+
      'WHERE shop_id=$1 AND provider_account_ref=$2 AND provider_event_id=$3',
      [input.shopId,input.providerAccountRef,input.eventId]);
    if(prev.rows[0]?.payload_digest!==input.payloadDigest||
      prev.rows[0]?.provider_status!==input.status)throw new Error('SMS_RECEIPT_REPLAY_TAMPERED');
    return {recorded:false,delivered:job.state==='DELIVERED'};
  }
  if(input.status==='DELIVERED'&&job.state!=='DELIVERED'){
    await tx.query('UPDATE pos_sms_outbox SET state=\'DELIVERED\','+
      'delivered_at=now(),completed_at=now(),updated_at=now(),'+
      'actual_cost_minor=COALESCE($3,actual_cost_minor) WHERE shop_id=$1 AND id=$2 '+
      'AND state IN (\'AWAITING_RECEIPT\',\'FAILED\',\'DELIVERED\')',
      [input.shopId,job.id,input.costMinor??null]);
  }else if(input.status==='FAILED'&&job.state==='AWAITING_RECEIPT'){
    await tx.query('UPDATE pos_sms_outbox SET state=\'FAILED\',completed_at=now(),'+
      'updated_at=now(),last_error_code=\'SIGNED_PROVIDER_FAILURE\' '+
      'WHERE shop_id=$1 AND id=$2',[input.shopId,job.id]);
  }
  return {recorded:true,delivered:input.status==='DELIVERED'||job.state==='DELIVERED'};
}
/** Role is verified again by the HTTP service; this is a defense-in-depth guard.
 * UNKNOWN_ACCEPTANCE requires provider investigation, not blind manual replay. */
export async function manuallyRetryFailedSms(tx:Tx,shopId:string,jobId:string,
  actor:{id:string;role:string},reason:string):Promise<boolean>{
  if(actor.role!=='OWNER'||reason.trim().length<8||reason.length>300)
    throw new Error('SMS_MANUAL_RESEND_FORBIDDEN');
  const r=await tx.query('SELECT * FROM pos_sms_outbox WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,jobId]);
  const j=r.rows[0] as Job|undefined;
  if(!j||j.state!=='FAILED')return false;
  const fresh=await eligibleCustomer(tx,shopId,j.invoice_id);
  if(!fresh||fresh.status!=='POSTED'||fresh.customer_id!==j.customer_id||
    fresh.suppressed||
    !fresh.consent_granted||!fresh.active||
    !normalizedBdPhone(fresh.phone)||digestPhone(fresh.phone)!==j.phone_sha256)return false;
  const copied=await tx.query(
    'INSERT INTO pos_sms_outbox(shop_id,invoice_id,customer_id,emi_plan_id,'+
    'schedule_revision,installment_no,due_on,event_type,source_key,dedupe_key,'+
    'phone_sha256,language,amount_minor,invoice_no) '+
    'SELECT shop_id,invoice_id,customer_id,emi_plan_id,schedule_revision,'+
    'installment_no,due_on,event_type,$3,$4,phone_sha256,language,amount_minor,invoice_no '+
    'FROM pos_sms_outbox WHERE shop_id=$1 AND id=$2 RETURNING id',
    [shopId,jobId,'owner-resend:'+jobId+':'+randomUUID(),
      smsDedupeKey([shopId,jobId,'manual',randomUUID()])]);
  if(!copied.rowCount)return false;
  await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) '+
    'VALUES($1,$2,$3,$4,$5::jsonb)',
    [shopId,actor.id,'POS_SMS_MANUAL_RESEND',jobId,JSON.stringify({
      newJobId:copied.rows[0].id,reason:reason.trim()})]);
  return true;
}
export async function posSmsSummary(tx:Tx,shopId:string){
  const r=await tx.query('SELECT state,COUNT(*)::int AS count,'+
    'COUNT(*) FILTER (WHERE actual_cost_minor IS NULL AND '+
    'state IN (\'AWAITING_RECEIPT\',\'DELIVERED\'))::int AS unpriced_count,'+
    'CASE WHEN COUNT(*) FILTER (WHERE actual_cost_minor IS NULL AND '+
    'state IN (\'AWAITING_RECEIPT\',\'DELIVERED\'))>0 THEN NULL ELSE '+
    'COALESCE(SUM(actual_cost_minor),0)::text END AS verified_cost_minor '+
    'FROM pos_sms_outbox WHERE shop_id=$1 GROUP BY state',[shopId]);
  return {items:r.rows.map(x=>({
    state:String(x.state),count:Number(x.count),
    unpricedCount:Number(x.unpriced_count),
    verifiedCostMinor:x.verified_cost_minor===null?null:String(x.verified_cost_minor)
  }))};
}
export async function posSmsEmiHistory(tx:Tx,shopId:string,planId:string){
  const q=await tx.query('SELECT id,invoice_id,event_type,state,created_at,'+
    'accepted_at,delivered_at,attempts,last_error_code,actual_cost_minor::text '+
    'FROM pos_sms_outbox WHERE shop_id=$1 AND emi_plan_id=$2 '+
    'ORDER BY created_at DESC,id DESC LIMIT 100',[shopId,planId]);
  return q.rows;
}
export async function posSmsHistory(tx:Tx,shopId:string,invoiceId:string){
  const q=await tx.query('SELECT id,event_type,state,created_at,accepted_at,'+
    'delivered_at,attempts,last_error_code,actual_cost_minor::text '+
    'FROM pos_sms_outbox WHERE shop_id=$1 AND invoice_id=$2 '+
    'ORDER BY created_at DESC,id DESC LIMIT 100',[shopId,invoiceId]);
  return q.rows; // No phone, token, SMS body, or secret ever returned.
}
