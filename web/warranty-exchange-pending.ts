/** Durable one-shot warranty exchange recovery guard.
 * Never issue financial/stock POST unless its exact idempotency key is already
 * recoverable after WebView/browser process death. No automatic retry.
 */
type StoragePort=Pick<Storage,'getItem'|'setItem'>;
export type WarrantyExchangePointer=Readonly<{claimId:string;key:string}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyPattern=/^[A-Za-z0-9_-]{16,100}$/;

export function persistWarrantyExchangeBeforePost(
 storage:StoragePort,storageKey:string,pointer:WarrantyExchangePointer
):WarrantyExchangePointer{
 if(!storageKey.startsWith('ozzyl:warranty-exchange:')||
  !uuid.test(pointer.claimId)||!keyPattern.test(pointer.key))
  throw Error('G16_WARRANTY_RECOVERY_POINTER_INVALID');
 let previous:string|null;
 try{previous=storage.getItem(storageKey);}
 catch{throw Error('G16_WARRANTY_RECOVERY_STORAGE_UNAVAILABLE');}
 // A stale cross-claim key may represent an uncertain committed transaction.
 // Do not overwrite it even if React state has not yet loaded from storage.
 if(previous!==null)throw Error('G16_WARRANTY_PREVIOUS_OUTCOME_UNRESOLVED');
 const serialized=JSON.stringify(pointer);
 try{
  storage.setItem(storageKey,serialized);
  if(storage.getItem(storageKey)!==serialized)
   throw Error('readback failed');
 }catch{
  throw Error('G16_WARRANTY_RECOVERY_STORAGE_UNAVAILABLE');
 }
 return pointer;
}

/**
 * Only a verified committed receipt or definite pre-write rejection may call
 * this. The exact durable pointer must still match; a failed/silent storage
 * delete cannot be presented as a cleared recovery state.
 */
export function clearWarrantyExchangeRecoveryPointer(
 storage:Pick<Storage,'getItem'|'removeItem'>,
 storageKey:string,pointer:WarrantyExchangePointer
):boolean{
 if(!storageKey.startsWith('ozzyl:warranty-exchange:')||
  !uuid.test(pointer.claimId)||!keyPattern.test(pointer.key))return false;
 try{
  const existing=storage.getItem(storageKey);
  if(existing===null)return true; // Already absent; no different request erased.
  if(existing!==JSON.stringify(pointer))return false;
  storage.removeItem(storageKey);
  return storage.getItem(storageKey)===null;
 }catch{return false;}
}
