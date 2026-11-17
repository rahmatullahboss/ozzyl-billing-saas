import test from 'node:test';
import assert from 'node:assert/strict';
import {
  g10RecoveryScope,g10RecoveryPointer,readG10PendingReceipt,
  saveG10PendingReceipt,clearCommittedG10PendingReceipt,
  type G10PendingStorage
} from '../web/commerce/g10-pending-receipt-store.js';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const one={shopId:id(1),actorUserId:id(2),originalInvoiceId:id(3),
  idempotencyKey:'g10_complete_'+id(4).replace(/-/g,'')};
class FakeStorage implements G10PendingStorage{
  readonly map=new Map<string,string>();
  getItem(k:string){return this.map.get(k)??null;}
  setItem(k:string,v:string){this.map.set(k,v);}
  removeItem(k:string){this.map.delete(k);}
}
test('G10 unresolved exchange recovery persists only a scoped, non-financial pointer',()=>{
  const store=new FakeStorage();
  const pending=g10RecoveryPointer(one,'2026-11-16T00:00:00.000Z');
  saveG10PendingReceipt(pending,store);
  assert.deepEqual(readG10PendingReceipt(id(1),id(2),store),pending);
  assert.equal(readG10PendingReceipt(id(1),id(8),store),null);
  assert.equal(readG10PendingReceipt(id(9),id(2),store),null);
  const raw=store.getItem(g10RecoveryScope(id(1),id(2)))!;
  assert.equal(raw.includes('customer'),false);
  assert.equal(raw.includes('amountMinor'),false);
  assert.equal(raw.includes('password'),false);
  assert.throws(()=>saveG10PendingReceipt(g10RecoveryPointer({
    ...one,idempotencyKey:'different_'+id(5).replace(/-/g,'')
  }),store),/G10_RECOVERY_ALREADY_PENDING/);
  clearCommittedG10PendingReceipt(pending,store);
  assert.equal(readG10PendingReceipt(id(1),id(2),store),null);
});
test('G10 storage write failure blocks before a POST; corrupt state stays fenced',()=>{
  const fail: G10PendingStorage={
    getItem:()=>null,setItem(){throw Error('Quota exceeded');},removeItem(){}
  };
  assert.throws(()=>saveG10PendingReceipt(g10RecoveryPointer(one),fail),
    /G10_RECOVERY_WRITE_FAILED/);
  const store=new FakeStorage();
  store.setItem(g10RecoveryScope(id(1),id(2)),'invalid json');
  assert.throws(()=>readG10PendingReceipt(id(1),id(2),store),
    /G10_RECOVERY_CORRUPT/);
  assert.throws(()=>saveG10PendingReceipt(g10RecoveryPointer(one),store),
    /G10_RECOVERY_CORRUPT/);
  assert.equal(store.getItem(g10RecoveryScope(id(1),id(2))),'invalid json');
});
test('G10 old receipt cannot erase a newer idempotency recovery pointer',()=>{
  const store=new FakeStorage();
  const old=g10RecoveryPointer(one,'2026-11-16T00:00:00.000Z');
  const newer=g10RecoveryPointer({...one,
    idempotencyKey:'g10_new_'+id(6).replace(/-/g,'')},
    '2026-11-16T00:00:01.000Z');
  saveG10PendingReceipt(newer,store);
  assert.throws(()=>clearCommittedG10PendingReceipt(old,store),
    /G10_RECOVERY_POINTER_CHANGED/);
  assert.deepEqual(readG10PendingReceipt(id(1),id(2),store),newer);
});
test('G10 pending key never auto-expires or silently drops an unknown commit',()=>{
  const store=new FakeStorage();
  const pointer=g10RecoveryPointer(one,'2025-01-01T00:00:00.000Z');
  saveG10PendingReceipt(pointer,store);
  assert.deepEqual(readG10PendingReceipt(id(1),id(2),store),pointer);
  assert.throws(()=>g10RecoveryPointer({...one,originalInvoiceId:'bad'}),
    /G10_RECOVERY_POINTER_INVALID/);
  assert.throws(()=>g10RecoveryScope('../another-shop',id(2)),
    /G10_RECOVERY_IDENTITY_INVALID/);
});
