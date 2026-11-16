/**
 * Durable, non-financial recovery pointer for an ambiguous G10 exchange POST.
 * NEVER stores customer details, money, credentials, a sale, or approval.
 * Storage is only a hint: an authenticated, shop-bound PG receipt read remains
 * the single authority for whether an exchange committed.
 *
 * Never auto-expire or silently clear an unresolved key. A second POST could
 * double-exchange if the first COMMIT succeeded but the HTTP ACK was lost.
 */
export interface G10PendingStorage{
  getItem(key:string):string|null;
  setItem(key:string,value:string):void;
  removeItem(key:string):void;
}
export type G10PendingReceipt={
  v:1;
  shopId:string;
  actorUserId:string;
  originalInvoiceId:string;
  idempotencyKey:string;
  createdAt:string;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const keyPattern=/^[A-Za-z0-9_-]{16,100}$/;
const root='ozzyl.g10.pending-receipt.v1';
export class G10PendingReceiptError extends Error{
  constructor(readonly code:string){super(code);this.name='G10PendingReceiptError';}
}
export function g10RecoveryScope(shopId:string,actorUserId:string){
  if(!uuid.test(shopId)||!uuid.test(actorUserId))
    throw new G10PendingReceiptError('G10_RECOVERY_IDENTITY_INVALID');
  return root+':'+shopId.toLowerCase()+':'+actorUserId.toLowerCase();
}
export function g10RecoveryPointer(input:Omit<G10PendingReceipt,'v'|'createdAt'>,
    createdAt=new Date().toISOString()):G10PendingReceipt{
  g10RecoveryScope(input.shopId,input.actorUserId);
  if(!uuid.test(input.originalInvoiceId)||!keyPattern.test(input.idempotencyKey)||
     typeof createdAt!=='string'||Number.isNaN(Date.parse(createdAt)))
    throw new G10PendingReceiptError('G10_RECOVERY_POINTER_INVALID');
  return {v:1,...input,createdAt};
}
function storage(explicit?:G10PendingStorage):G10PendingStorage{
  if(explicit)return explicit;
  try{
    if(typeof window!=='undefined'&&window.localStorage)return window.localStorage;
  }catch{/* privacy mode or disabled storage: fail closed */}
  throw new G10PendingReceiptError('G10_RECOVERY_STORAGE_UNAVAILABLE');
}
function verified(raw:string,shopId:string,actorUserId:string):G10PendingReceipt{
  let parsed:unknown;
  try{parsed=JSON.parse(raw);}catch{
    throw new G10PendingReceiptError('G10_RECOVERY_CORRUPT');
  }
  if(!parsed||typeof parsed!=='object')throw new G10PendingReceiptError('G10_RECOVERY_CORRUPT');
  const p=parsed as Partial<G10PendingReceipt>;
  if(p.v!==1||typeof p.shopId!=='string'||typeof p.actorUserId!=='string'||
     typeof p.originalInvoiceId!=='string'||typeof p.idempotencyKey!=='string'||
     typeof p.createdAt!=='string'||!uuid.test(p.originalInvoiceId)||
     !keyPattern.test(p.idempotencyKey)||Number.isNaN(Date.parse(p.createdAt))||
     g10RecoveryScope(p.shopId,p.actorUserId)!==g10RecoveryScope(shopId,actorUserId))
    throw new G10PendingReceiptError('G10_RECOVERY_CORRUPT');
  return p as G10PendingReceipt;
}
export function readG10PendingReceipt(shopId:string,actorUserId:string,
    source?:G10PendingStorage):G10PendingReceipt|null{
  const key=g10RecoveryScope(shopId,actorUserId);
  let raw:string|null;
  try{raw=storage(source).getItem(key);}
  catch(e){
    if(e instanceof G10PendingReceiptError)throw e;
    throw new G10PendingReceiptError('G10_RECOVERY_READ_FAILED');
  }
  return raw===null?null:verified(raw,shopId,actorUserId);
}
export function saveG10PendingReceipt(pending:G10PendingReceipt,
    source?:G10PendingStorage){
  const key=g10RecoveryScope(pending.shopId,pending.actorUserId);
  verified(JSON.stringify(pending),pending.shopId,pending.actorUserId);
  if(readG10PendingReceipt(pending.shopId,pending.actorUserId,source))
    throw new G10PendingReceiptError('G10_RECOVERY_ALREADY_PENDING');
  try{storage(source).setItem(key,JSON.stringify(pending));}
  catch{throw new G10PendingReceiptError('G10_RECOVERY_WRITE_FAILED');}
  // Storage can be quota-limited, evicted, or blocked. Verify persistence
  // BEFORE the POST leaves this device, or refuse the financial operation.
  const written=readG10PendingReceipt(pending.shopId,pending.actorUserId,source);
  if(!written||written.idempotencyKey!==pending.idempotencyKey||
     written.originalInvoiceId!==pending.originalInvoiceId)
    throw new G10PendingReceiptError('G10_RECOVERY_WRITE_FAILED');
}
export function clearCommittedG10PendingReceipt(pending:G10PendingReceipt,
    source?:G10PendingStorage){
  const key=g10RecoveryScope(pending.shopId,pending.actorUserId);
  const previous=readG10PendingReceipt(pending.shopId,pending.actorUserId,source);
  if(!previous)return;
  // Never clear a newer/someone else's pending exchange on a late response.
  if(previous.idempotencyKey!==pending.idempotencyKey||
     previous.originalInvoiceId!==pending.originalInvoiceId||
     previous.createdAt!==pending.createdAt)
    throw new G10PendingReceiptError('G10_RECOVERY_POINTER_CHANGED');
  try{storage(source).removeItem(key);}
  catch{throw new G10PendingReceiptError('G10_RECOVERY_CLEAR_FAILED');}
  if(readG10PendingReceipt(pending.shopId,pending.actorUserId,source))
    throw new G10PendingReceiptError('G10_RECOVERY_CLEAR_FAILED');
}
