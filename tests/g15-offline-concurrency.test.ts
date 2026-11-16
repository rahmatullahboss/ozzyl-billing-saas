import {test} from 'node:test';
import assert from 'node:assert/strict';
import {G15LocalRepository,G15MemoryStore} from '../web/commerce/g15-offline-store.js';
import {G15DraftSyncCoordinator} from '../web/commerce/g15-draft-sync.js';
import type {createHeldCartClient,DurableCartDto} from '../web/commerce/durable-held-cart-client.js';
import {parseHeldCartEditor} from '../src/commerce/held-cart-contract.js';

const shop='11111111-1111-4111-8111-111111111111';
const actor='33333333-3333-4333-8333-333333333333';
const product='55555555-5555-4555-8555-555555555555';
const row='66666666-6666-4666-8666-666666666666';
const identity={shopId:shop,actorId:actor};
const lines=[{rowId:row,productId:product,quantity:'2',unitCode:'PCS' as const}];
const productInfo={shopId:shop,id:product,name:'Rice',active:true,
  unitCode:'PCS' as const,unitPriceMinor:12500,trackStock:true,availableBaseUnits:10};
type Client=Pick<ReturnType<typeof createHeldCartClient>,'create'|'get'>;
const auth={
  currentIdentity:async()=>({...identity,authorized:true}),
  loadProducts:async()=>[{...productInfo}]
};
function server(id:string,editor:unknown):DurableCartDto{
  const time='2026-11-15T12:00:00Z';
  return {id,shopId:shop,ownerUserId:actor,revision:1,
    editor:parseHeldCartEditor(editor),
    financialState:'DRAFT_ONLY',postingAllowed:false,
    createdAt:time,updatedAt:time,expiresAt:'2026-11-22T12:00:00Z'};
}
test('two-device sync of one persisted cart has exactly one G12 create',async()=>{
  const storage=new G15MemoryStore();
  const repoA=new G15LocalRepository(storage),repoB=new G15LocalRepository(storage);
  await repoA.cacheCatalog(identity,[productInfo]);
  let creates=0;
  const client:Client={
    create:async(_shop,id,editor)=>{creates++;return {draft:server(id,editor),replayed:false};},
    get:async()=>{throw Error('not required');}
  };
  const a=new G15DraftSyncCoordinator(repoA,client,auth);
  const b=new G15DraftSyncCoordinator(repoB,client,auth);
  a.bind(identity);b.bind(identity);
  const draft=await a.createOffline(lines);
  const reviewA=await a.prepareReview(draft.operationId);
  const reviewB=await b.prepareReview(draft.operationId);
  const results=await Promise.allSettled([
    a.confirmServerDraft(draft.operationId,reviewA.reviewToken,
      {operatorConfirmed:true,priceChangeAcknowledged:true}),
    b.confirmServerDraft(draft.operationId,reviewB.reviewToken,
      {operatorConfirmed:true,priceChangeAcknowledged:true})
  ]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,1);
  assert.equal(creates,1);
  assert.equal((await repoA.get(identity,draft.operationId))?.state,'CONFIRMED_SERVER_DRAFT');
});
test('concurrent same-device confirm refuses second in-flight request',async()=>{
  const repo=new G15LocalRepository(new G15MemoryStore());
  await repo.cacheCatalog(identity,[productInfo]);
  let release!:()=>void,creates=0;
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  const client:Client={
    create:async(_shop,id,editor)=>{
      creates++;await waiting;return {draft:server(id,editor),replayed:false};
    },
    get:async()=>{throw Error('not required');}
  };
  const bridge=new G15DraftSyncCoordinator(repo,client,auth);bridge.bind(identity);
  const draft=await bridge.createOffline(lines);
  const review=await bridge.prepareReview(draft.operationId);
  const first=bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:true});
  await assert.rejects(bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:true}),/G15_IN_FLIGHT/);
  release();
  const result=await first;
  assert.equal(result.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(creates,1);
});
test('actor switches while request is in-flight: no prior-account result exposed',async()=>{
  const repo=new G15LocalRepository(new G15MemoryStore());
  await repo.cacheCatalog(identity,[productInfo]);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  let creates=0;
  const client:Client={
    create:async(_shop,id,editor)=>{creates++;await pending;
      return {draft:server(id,editor),replayed:false};},
    get:async()=>{throw Error('not required');}
  };
  const bridge=new G15DraftSyncCoordinator(repo,client,auth);bridge.bind(identity);
  const draft=await bridge.createOffline(lines);
  const review=await bridge.prepareReview(draft.operationId);
  const request=bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:true});
  // Yield until the coordinator has entered the async request path.
  await new Promise(resolve=>setTimeout(resolve,10));
  bridge.bind({shopId:shop,actorId:'44444444-4444-4444-8444-444444444444'});
  release();
  const result=await request;
  assert.equal(result.status,'SESSION_CHANGED');
  assert.equal((await bridge.list()).length,0);
  assert.equal(creates,1);
  assert.equal((await repo.get(identity,draft.operationId))?.state,'SYNC_OUTCOME_UNKNOWN');
});
test('cross-tab CAS allows only one draft revision update',async()=>{
  const store=new G15MemoryStore();
  const r1=new G15LocalRepository(store),r2=new G15LocalRepository(store);
  const initial=await r1.create(identity,lines);
  const copy=await r2.get(identity,initial.operationId);
  const outcomes=await Promise.allSettled([
    r1.change(identity,initial,{lines:[{...lines[0],quantity:'3'}]}),
    r2.change(identity,copy!,{lines:[{...lines[0],quantity:'4'}]})
  ]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
  assert.equal((await r1.get(identity,initial.operationId))?.revision,2);
});

test('P1 reviewer regression: stale-tab discard cannot delete a newly unknown sync',async()=>{
  const storage=new G15MemoryStore();
  const repo=new G15LocalRepository(storage);
  const draft=await repo.create(identity,lines);
  const original=storage.compareAndDeleteSafeLocal.bind(storage);
  storage.compareAndDeleteSafeLocal=async(key,revision)=>{
    // Simulate another tab's write between discard's GET and its atomic delete.
    await repo.change(identity,draft,{state:'SYNC_OUTCOME_UNKNOWN',
      editorDigest:'a'.repeat(64)});
    return original(key,revision);
  };
  await assert.rejects(repo.discard(identity,draft.operationId),/G15_REVISION_CONFLICT/);
  const stillThere=await repo.get(identity,draft.operationId);
  assert.equal(stillThere?.state,'SYNC_OUTCOME_UNKNOWN');
  assert.equal(stillThere?.operationId,draft.operationId);
});

test('reviewer P2 regression: capacity checked before writing; list remains usable',async()=>{
  const store=new G15MemoryStore();
  const repo=new G15LocalRepository(store);
  for(let i=0;i<100;i++)await repo.create(identity,lines);
  assert.equal((await repo.list(identity)).length,100);
  await assert.rejects(repo.create(identity,lines),/G15_DRAFT_LIMIT/);
  const before=await repo.list(identity);
  await repo.discard(identity,before[0].operationId);
  assert.equal((await repo.list(identity)).length,99);
  await repo.create(identity,lines);
  assert.equal((await repo.list(identity)).length,100);
});

test('reviewer P2 regression: list ignores draft removed in another tab after keys scan',async()=>{
  const store=new G15MemoryStore();
  const repo=new G15LocalRepository(store);
  const record=await repo.create(identity,lines);
  const original=store.get.bind(store);
  store.get=async key=>key.endsWith('/'+record.operationId)?undefined:original(key);
  assert.deepEqual(await repo.list(identity),[]);
});

test('confirmed G12 server Hold allows clearing only its local copy',async()=>{
  const repo=new G15LocalRepository(new G15MemoryStore());
  const draft=await repo.create(identity,lines);
  await repo.change(identity,draft,{state:'CONFIRMED_SERVER_DRAFT',serverRevision:1});
  await repo.discard(identity,draft.operationId);
  assert.equal(await repo.get(identity,draft.operationId),null);
});
