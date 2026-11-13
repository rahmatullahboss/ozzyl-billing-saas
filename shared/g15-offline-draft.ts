/**
 * G15 source-only foundation. Deliberately NOT a financial queue or persistence layer.
 * Nothing here posts a bill, reserves stock, records payment or authenticates an actor.
 */

export type LocalDraftState =
  'LOCAL_DRAFT'|'PENDING_LOCAL'|'SUBMITTING'|'NEEDS_REVIEW'|
  'OUTCOME_UNKNOWN'|'SERVER_CONFIRMED'|'REJECTED';

export type OfflineDraft = Readonly<{
  schemaVersion:1;
  localId:string;
  idempotencyKey:string;
  shopId:string;
  actorId:string;
  branchId?:string;
  createdAt:string;
  expiresAt:string;
  payloadSha256:string;
  canonicalPayloadVersion:number;
  payload:unknown;
  state:LocalDraftState;
  serverReceipt?:Readonly<{invoiceId:string;invoiceNo:string}>;
  rejectionReason?:string;
}>;

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const MAX_BYTES=32*1024;
const SEVEN_DAYS=7*24*60*60*1000;
const forbidden=/^(?:password|cookie|authorization|token|session|secret|accessToken|refreshToken|providerKey)$/i;

function fail(reason:string):never {throw new Error('G15_'+reason);}
function assertId(id:string):void {if(typeof id!=='string'||!UUID.test(id))fail('INVALID_ID');}
async function checkedPayload(value:unknown):Promise<{payload:unknown;sha256:string}>{
  if(value===null||typeof value!=='object'||Array.isArray(value))fail('INVALID_PAYLOAD');
  const json=JSON.stringify(value,(key,v)=>{
    if(key&&forbidden.test(key))fail('CREDENTIAL_FORBIDDEN');
    if(typeof v==='bigint'||typeof v==='function')fail('INVALID_PAYLOAD');
    return v;
  });
  const bytes=new TextEncoder().encode(json);
  if(bytes.byteLength>MAX_BYTES)fail('PAYLOAD_TOO_LARGE');
  if(!globalThis.crypto?.subtle)fail('CRYPTO_UNAVAILABLE');
  const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const parsed:unknown=JSON.parse(json);
  return {payload:parsed,sha256};
}
function newCopy(draft:OfflineDraft,changes:Partial<OfflineDraft>):OfflineDraft{
  return Object.freeze({...draft,...changes});
}

export async function createLocalPosDraft(input:{
  shopId:string;actorId:string;branchId?:string;payload:unknown;
  now?:Date;localId?:string;idempotencyKey?:string;
}):Promise<OfflineDraft>{
  assertId(input.shopId);assertId(input.actorId);
  if(input.branchId!==undefined)assertId(input.branchId);
  if(!globalThis.crypto?.randomUUID)fail('CRYPTO_UNAVAILABLE');
  const localId=input.localId??globalThis.crypto.randomUUID();
  const idempotencyKey=input.idempotencyKey??globalThis.crypto.randomUUID();
  assertId(localId);assertId(idempotencyKey);
  const now=input.now??new Date();
  if(!Number.isFinite(now.getTime()))fail('INVALID_TIME');
  const {payload,sha256}=await checkedPayload(input.payload);
  return Object.freeze({
    schemaVersion:1,localId,idempotencyKey,
    shopId:input.shopId,actorId:input.actorId,
    ...(input.branchId?{branchId:input.branchId}:{}),
    createdAt:now.toISOString(),
    expiresAt:new Date(now.getTime()+SEVEN_DAYS).toISOString(),
    canonicalPayloadVersion:1,payloadSha256:sha256,payload,
    state:'LOCAL_DRAFT' as const
  });
}

/** Explicit operator action only; never trigger from network reconnect event. */
export function markPendingAfterOperatorReview(draft:OfflineDraft,check:{
  sessionFresh:boolean;membershipActive:boolean;branchGranted:boolean;
  policyFresh:boolean;priceFresh:boolean;stockFresh:boolean;
  confirmedByOperator:boolean;now?:Date;
}):OfflineDraft{
  if(!['LOCAL_DRAFT','PENDING_LOCAL','NEEDS_REVIEW'].includes(draft.state))
    fail('INVALID_TRANSITION');
  if((check.now??new Date()).getTime()>=new Date(draft.expiresAt).getTime())
    return newCopy(draft,{state:'NEEDS_REVIEW',rejectionReason:'EXPIRED_LOCAL_DRAFT'});
  if(!check.sessionFresh||!check.membershipActive||!check.branchGranted||
     !check.policyFresh||!check.priceFresh||!check.stockFresh||!check.confirmedByOperator)
    return newCopy(draft,{state:'NEEDS_REVIEW',rejectionReason:'REVALIDATION_REQUIRED'});
  return newCopy(draft,{state:'PENDING_LOCAL',rejectionReason:undefined});
}

export function beginSupervisedSubmission(draft:OfflineDraft):OfflineDraft{
  if(draft.state!=='PENDING_LOCAL')fail('NOT_REVIEWED');
  return newCopy(draft,{state:'SUBMITTING'});
}

/** Used on timeout/untrusted response; NEVER reissue a different idempotency key. */
export function markUnknownCommit(draft:OfflineDraft):OfflineDraft{
  if(draft.state!=='SUBMITTING')fail('INVALID_TRANSITION');
  return newCopy(draft,{state:'OUTCOME_UNKNOWN'});
}
export async function replayOriginalIntent(draft:OfflineDraft):Promise<Readonly<{
  idempotencyKey:string;shopId:string;branchId?:string;payload:unknown;payloadSha256:string
}>>{
  if(draft.state!=='OUTCOME_UNKNOWN')fail('REPLAY_ONLY_UNKNOWN');
  const checked=await checkedPayload(draft.payload);
  if(checked.sha256!==draft.payloadSha256)fail('PAYLOAD_TAMPERED');
  return Object.freeze({idempotencyKey:draft.idempotencyKey,shopId:draft.shopId,
    ...(draft.branchId?{branchId:draft.branchId}:{}),
    payload:checked.payload,payloadSha256:draft.payloadSha256});
}
export function confirmServerInvoice(draft:OfflineDraft,
  acknowledgement:{invoiceId:string;invoiceNo:string;committed:boolean}):OfflineDraft{
  if(!['SUBMITTING','OUTCOME_UNKNOWN'].includes(draft.state))fail('INVALID_TRANSITION');
  if(acknowledgement.committed!==true)fail('NO_COMMIT_ACK');
  assertId(acknowledgement.invoiceId);
  if(!/^[1-9][0-9]{0,18}$/.test(acknowledgement.invoiceNo))fail('INVALID_SERVER_INVOICE');
  return newCopy(draft,{state:'SERVER_CONFIRMED',
    serverReceipt:Object.freeze({invoiceId:acknowledgement.invoiceId,
      invoiceNo:acknowledgement.invoiceNo})});
}
export function markServerRejection(draft:OfflineDraft,reason:string):OfflineDraft{
  if(!['SUBMITTING','OUTCOME_UNKNOWN'].includes(draft.state))fail('INVALID_TRANSITION');
  if(!reason||reason.length>120)fail('INVALID_REJECTION');
  return newCopy(draft,{state:'REJECTED',rejectionReason:reason});
}
export function isPostedSale(draft:OfflineDraft):boolean{
  return draft.state==='SERVER_CONFIRMED'&&!!draft.serverReceipt;
}
export function offlineDraftLabel(draft:OfflineDraft):string{
  if(isPostedSale(draft))return 'সার্ভার-নিশ্চিত বিল #'+draft.serverReceipt!.invoiceNo;
  if(draft.state==='OUTCOME_UNKNOWN')return 'ফল অনিশ্চিত — একই অনুরোধ যাচাই করুন';
  if(draft.state==='NEEDS_REVIEW')return 'পুনরায় যাচাই প্রয়োজন — বিক্রি সম্পন্ন হয়নি';
  return 'লোকাল খসড়া — বিক্রি সম্পন্ন হয়নি';
}

/** Ephemeral per-login store ONLY. No IndexedDB/localStorage until crypto/privacy gate. */
export class EphemeralPosDrafts{
  private readonly values=new Map<string,OfflineDraft>();
  constructor(private readonly maxDrafts=25){}
  put(draft:OfflineDraft):void{
    if(this.maxDrafts<1||this.maxDrafts>100)fail('INVALID_CAPACITY');
    if(!this.values.has(draft.localId)&&this.values.size>=this.maxDrafts)fail('QUEUE_FULL');
    this.values.set(draft.localId,draft);
  }
  list(shopId:string,actorId:string,now=new Date()):readonly OfflineDraft[]{
    return [...this.values.values()].filter(d=>d.shopId===shopId&&d.actorId===actorId&&
      new Date(d.expiresAt).getTime()>now.getTime());
  }
  clearOnLogout():void{this.values.clear();}
  get size():number{return this.values.size;}
}
