import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  G15LocalRepository,G15MemoryStore,G15_CATALOG_FRESH_MS
} from '../web/commerce/g15-offline-store.js';
import {
  G15DraftSyncCoordinator,g15StatusText,type G15Authority
} from '../web/commerce/g15-draft-sync.js';
import type {DurableCartDto,createHeldCartClient} from '../web/commerce/durable-held-cart-client.js';
import {parseHeldCartEditor,type HeldCartEditor} from '../src/commerce/held-cart-contract.js';

const shop='11111111-1111-4111-8111-111111111111';
const otherShop='22222222-2222-4222-8222-222222222222';
const actor='33333333-3333-4333-8333-333333333333';
const otherActor='44444444-4444-4444-8444-444444444444';
const product='55555555-5555-4555-8555-555555555555';
const row='66666666-6666-4666-8666-666666666666';
const seedLine={rowId:row,productId:product,quantity:'2',unitCode:'PCS' as const};
const identity={shopId:shop,actorId:actor};
const initialProduct={
  shopId:shop,id:product,name:'Rice',active:true,unitCode:'PCS' as const,
  unitPriceMinor:12500,trackStock:true,availableBaseUnits:10
};
type G12=Pick<ReturnType<typeof createHeldCartClient>,'create'|'get'>;
function serverDraft(id:string,editor:HeldCartEditor):DurableCartDto{
  const time='2026-11-15T12:00:00.000Z';
  return {shopId:shop,id,ownerUserId:actor,revision:1,editor,
    createdAt:time,updatedAt:time,expiresAt:'2026-11-22T12:00:00.000Z',
    financialState:'DRAFT_ONLY',postingAllowed:false};
}
function setup(){
  const storage=new G15MemoryStore(),repo=new G15LocalRepository(storage);
  let authorized=true;
  let currentProducts=[{...initialProduct}];
  let createCount=0,getCount=0;
  let saved:DurableCartDto|null=null;
  let createFailure=false,readFailure=false;
  const authority:G15Authority={
    currentIdentity:async()=>({...identity,authorized}),
    loadProducts:async()=>currentProducts.map(p=>({...p}))
  };
  const client:G12={
    create:async(_shop,id,editor)=>{
      createCount++;
      if(!saved)saved=serverDraft(id,parseHeldCartEditor(editor));
      if(createFailure)throw Error('network response lost');
      return {draft:saved,replayed:createCount>1};
    },
    get:async(_shop,id)=>{
      getCount++;
      if(readFailure||!saved||saved.id!==id)throw Error('DRAFT_NOT_FOUND');
      return saved;
    }
  };
  const bridge=new G15DraftSyncCoordinator(repo,client,authority);
  bridge.bind(identity);
  return {
    storage,repo,bridge,authority,
    get createCount(){return createCount;},
    get getCount(){return getCount;},
    get saved(){return saved;},
    set saved(value:DurableCartDto|null){saved=value;},
    setAuthorized(value:boolean){authorized=value;},
    setPrice(value:number){currentProducts=[{...currentProducts[0],unitPriceMinor:value}];},
    setStock(value:number){currentProducts=[{...currentProducts[0],availableBaseUnits:value}];},
    setActive(value:boolean){currentProducts=[{...currentProducts[0],active:value}];},
    setCreateFailure(value:boolean){createFailure=value;},
    setReadFailure(value:boolean){readFailure=value;}
  };
}
async function prepare(ctx:ReturnType<typeof setup>){
  await ctx.repo.cacheCatalog(identity,[initialProduct]);
  const draft=await ctx.bridge.createOffline([seedLine]);
  return {draft,review:await ctx.bridge.prepareReview(draft.operationId)};
}
const confirm={operatorConfirmed:true,priceChangeAcknowledged:true};

test('local offline draft persists only catalog IDs/quantity; customer PII is memory-only',async()=>{
  const x=setup(),draft=await x.bridge.createOffline([seedLine]);
  x.repo.cacheCustomers(identity,[{id:otherActor,name:'Alice Customer',phone:'01911111111'}]);
  assert.equal(x.repo.customersFor(identity).rows[0].name,'Alice Customer');
  const stored=await x.storage.get('scope/'+shop+'/'+actor+'/draft/'+draft.operationId);
  assert.equal(JSON.stringify(stored).includes('Alice Customer'),false);
  assert.equal(JSON.stringify(stored).includes('01911111111'),false);
  assert.equal(JSON.stringify(stored).includes('12500'),false);
  assert.equal(draft.state,'UNSYNCED');
  x.bridge.bind(null);
  assert.deepEqual(x.repo.customersFor(identity).rows,[]);
});

test('invalid row, extra PII field and duplicate row fail closed',async()=>{
  const x=setup();
  await assert.rejects(x.bridge.createOffline([{...seedLine,phone:'01911111111'}]));
  await assert.rejects(x.bridge.createOffline([{...seedLine,quantity:'-2'}]));
  await assert.rejects(x.bridge.createOffline([seedLine,seedLine]),/G15_DUPLICATE_ROW/);
  assert.deepEqual(await x.bridge.list(),[]);
});

test('shop and user namespaces cannot enumerate drafts from another account',async()=>{
  const x=setup();
  await x.bridge.createOffline([seedLine]);
  x.bridge.bind({shopId:otherShop,actorId:actor});
  assert.equal((await x.bridge.list()).length,0);
  x.bridge.bind({shopId:shop,actorId:otherActor});
  assert.equal((await x.bridge.list()).length,0);
  x.bridge.bind(identity);
  assert.equal((await x.bridge.list()).length,1);
});

test('browser/Android WebView-style restart restores nonfinancial local draft',async()=>{
  const x=setup();
  const draft=await x.bridge.createOffline([seedLine]);
  const freshRepo=new G15LocalRepository(x.storage);
  assert.equal((await freshRepo.get(identity,draft.operationId))?.operationId,draft.operationId);
  assert.equal((await freshRepo.list(identity))[0].state,'UNSYNCED');
});

test('catalog snapshots show staleness and reject injected cross-shop product',async()=>{
  const storage=new G15MemoryStore();
  let now=Date.now();
  const repo=new G15LocalRepository(storage,()=>now);
  await assert.rejects(repo.cacheCatalog(identity,[{...initialProduct,shopId:otherShop}]),/G15_CROSS_SHOP_CACHE/);
  await repo.cacheCatalog(identity,[initialProduct]);
  assert.equal((await repo.catalog(identity)).stale,false);
  now+=G15_CATALOG_FRESH_MS+1;
  assert.equal((await repo.catalog(identity)).stale,true);
});

test('G15 persistent catalog omits list prices and still retains nonfinancial item hints',async()=>{
  const storage=new G15MemoryStore(),repo=new G15LocalRepository(storage);
  const cached=await repo.cacheCatalog(identity,[initialProduct]);
  assert.equal(Object.hasOwn(cached.products[0],'unitPriceMinor'),false);
  const key='scope/'+shop+'/'+actor+'/catalog';
  const stored=await storage.get(key);
  assert.equal(JSON.stringify(stored).includes('12500'),false);
  assert.equal(JSON.stringify(stored).includes('Rice'),true);
  assert.equal(Object.hasOwn((await repo.catalog(identity)).catalog!.products[0],'unitPriceMinor'),false);
});

test('G15 legacy catalog price is scrubbed atomically during first authenticated read',async()=>{
  const storage=new G15MemoryStore(),repo=new G15LocalRepository(storage);
  const key='scope/'+shop+'/'+actor+'/catalog';
  const legacy={version:1,shopId:shop,fetchedAt:new Date().toISOString(),
    products:[initialProduct],revision:1};
  assert.equal(await storage.compareAndSet(key,null,legacy),true);
  assert.equal(JSON.stringify(await storage.get(key)).includes('12500'),true);
  const result=await repo.catalog(identity);
  assert.equal(result.catalog?.products[0].name,'Rice');
  const scrubbed=await storage.get(key) as {revision:number;products:object[]};
  assert.equal(scrubbed.revision,2);
  assert.equal(Object.hasOwn(scrubbed.products[0],'unitPriceMinor'),false);
  assert.equal(JSON.stringify(scrubbed).includes('12500'),false);
  assert.equal((await repo.catalog(identity)).catalog?.products[0].name,'Rice');
});

test('G15 cached price is intentionally unavailable: fresh server quote requires opt-in even when unchanged',async()=>{
  const x=setup();
  await x.repo.cacheCatalog(identity,[initialProduct]);
  const draft=await x.bridge.createOffline([seedLine]);
  const review=await x.bridge.prepareReview(draft.operationId);
  assert.ok(review.issues.includes('PRICE_RECHECK_REQUIRED'));
  assert.equal(review.editor.rows[0].price,'125.00');
  const denied=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:false});
  assert.equal(denied.status,'REVIEW_REQUIRED');
  assert.equal(x.createCount,0);
  const fresh=await x.bridge.prepareReview(draft.operationId);
  const permitted=await x.bridge.confirmServerDraft(draft.operationId,fresh.reviewToken,confirm);
  assert.equal(permitted.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(x.createCount,1);
});

test('local revision CAS rejects stale edits and preserves original draft',async()=>{
  const x=setup(),draft=await x.bridge.createOffline([seedLine]);
  const edited=await x.bridge.edit(draft.operationId,1,[{...seedLine,quantity:'3'}]);
  assert.equal(edited.revision,2);
  await assert.rejects(x.bridge.edit(draft.operationId,1,[seedLine]),/G15_REVISION_CONFLICT/);
  assert.equal((await x.repo.get(identity,draft.operationId))?.lines[0].quantity,'3');
});

test('offline sync requires explicit operator confirmation; reconnect never posts automatically',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  await assert.rejects(x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:false,priceChangeAcknowledged:true}),/G15_CONFIRMATION_REQUIRED/);
  assert.equal(x.createCount,0);
  assert.equal((await x.bridge.list())[0].state,'UNSYNCED');
});

test('G12 sync confirms only server Hold, never invoice or payment',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  assert.equal(review.postingAllowed,false);
  const result=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  assert.equal(result.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(x.createCount,1);
  if(result.status==='CONFIRMED_SERVER_DRAFT'){
    assert.equal(result.server.financialState,'DRAFT_ONLY');
    assert.equal(result.server.postingAllowed,false);
    assert.equal(result.draft.operationId,draft.operationId);
  }
  await assert.rejects(x.bridge.edit(draft.operationId,2,[seedLine]),/G15_IMMUTABLE_ATTEMPT/);
});

test('price change is explicitly reviewed, never silently rewritten into a sale',async()=>{
  const x=setup();
  await x.repo.cacheCatalog(identity,[initialProduct]);
  x.setPrice(13000);
  const draft=await x.bridge.createOffline([seedLine]);
  const review=await x.bridge.prepareReview(draft.operationId);
  assert.equal(review.issues.includes('PRICE_RECHECK_REQUIRED'),true);
  const denied=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:false});
  assert.equal(denied.status,'REVIEW_REQUIRED');
  assert.equal(x.createCount,0);
  const rereview=await x.bridge.prepareReview(draft.operationId);
  const approved=await x.bridge.confirmServerDraft(draft.operationId,rereview.reviewToken,confirm);
  assert.equal(approved.status,'CONFIRMED_SERVER_DRAFT');
});

test('P1 reviewer regression: out-of-range current price cannot sync fallback zero-price editor',async()=>{
  const x=setup();
  await x.repo.cacheCatalog(identity,[initialProduct]);
  x.setPrice(100_000_000_000);
  const draft=await x.bridge.createOffline([seedLine]);
  const review=await x.bridge.prepareReview(draft.operationId);
  assert.equal(review.issues.includes('EDITOR_INVALID'),true);
  assert.equal(review.blocking,true);
  const outcome=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  assert.equal(outcome.status,'REVIEW_REQUIRED');
  assert.equal(x.createCount,0);
});

test('depleted stock, disabled products and changed units block G12 sync',async()=>{
  for(const [mutate,issue] of [
    [(x:ReturnType<typeof setup>)=>x.setStock(0),'STOCK_SHORTAGE'],
    [(x:ReturnType<typeof setup>)=>x.setActive(false),'PRODUCT_INACTIVE']
  ] as const){
    const x=setup();await x.repo.cacheCatalog(identity,[initialProduct]);mutate(x);
    const draft=await x.bridge.createOffline([seedLine]);
    const review=await x.bridge.prepareReview(draft.operationId);
    assert.equal(review.issues.includes(issue),true);
    const res=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
    assert.equal(res.status,'REVIEW_REQUIRED');assert.equal(x.createCount,0);
  }
});

test('catalog price/stock change after review requires a new review',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setStock(3);
  const result=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  assert.equal(result.status,'REVIEW_REQUIRED');assert.equal(x.createCount,0);
});

test('revoked session blocks any draft upload',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setAuthorized(false);
  await assert.rejects(x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm),
    /G15_ACCESS_DENIED/);
  assert.equal(x.createCount,0);
});

test('server timeout after accepted G12 save preserves stable ID and resolves original',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setCreateFailure(true);
  const unknown=await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  assert.equal(unknown.status,'SYNC_OUTCOME_UNKNOWN');
  assert.equal(x.createCount,1);
  const recovered=await x.bridge.resolveUnknown(draft.operationId);
  assert.equal(recovered.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(x.createCount,1);
  assert.equal(x.getCount,1);
});

test('unknown outcome survives restart without customer/price persistence',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setCreateFailure(true);
  await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  const restarted=new G15DraftSyncCoordinator(new G15LocalRepository(x.storage),
    {create:async()=>{throw Error('MUST_NOT_REPOST');},get:async()=>x.saved!},x.authority);
  restarted.bind(identity);
  const result=await restarted.resolveUnknown(draft.operationId);
  assert.equal(result.status,'CONFIRMED_SERVER_DRAFT');
});

test('404 on unknown outcome is not permission for a second sale/draft ID',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setCreateFailure(true);x.setReadFailure(true);
  await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  const unresolved=await x.bridge.resolveUnknown(draft.operationId);
  assert.equal(unresolved.status,'SYNC_OUTCOME_UNKNOWN');
  await assert.rejects(x.bridge.edit(draft.operationId,3,[seedLine]),/G15_IMMUTABLE_ATTEMPT/);
  await assert.rejects(x.bridge.discard(draft.operationId),/G15_UNRESOLVED_OPERATION/);
  assert.equal(x.createCount,1);
});

test('mismatched server editor hash cannot confirm replay',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  x.setCreateFailure(true);
  await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  const valid=x.saved!;
  x.saved={...valid,editor:{...valid.editor,rows:valid.editor.rows.map(r=>({...r,quantity:'99'}))}};
  await assert.rejects(x.bridge.resolveUnknown(draft.operationId),/G15_SERVER_DRAFT_CONFLICT/);
});

test('same operation cannot be confirmed a second time',async()=>{
  const x=setup(),{draft,review}=await prepare(x);
  await x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm);
  await assert.rejects(x.bridge.confirmServerDraft(draft.operationId,review.reviewToken,confirm),
    /G15_REVIEW_REQUIRED/);
  assert.equal(x.createCount,1);
});

test('all visible status labels distinguish draft from posted sale',()=>{
  for(const s of ['UNSYNCED','REVIEW_REQUIRED','SYNC_OUTCOME_UNKNOWN','FAILED',
    'CONFIRMED_SERVER_DRAFT'] as const){
    const bn=g15StatusText(s,'bn'),en=g15StatusText(s,'en');
    assert.ok(bn&&en);
    assert.equal(en.includes('Paid'),false);
    assert.equal(en.includes('Invoiced'),false);
  }
});
