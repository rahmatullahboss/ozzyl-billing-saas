import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {G15LocalRepository,G15MemoryStore} from '../web/commerce/g15-offline-store.js';
import {G15DraftSyncCoordinator} from '../web/commerce/g15-draft-sync.js';
import {HeldCartClientError,type createHeldCartClient,type DurableCartDto} from '../web/commerce/durable-held-cart-client.js';
import {parseHeldCartEditor,type HeldCartEditor} from '../src/commerce/held-cart-contract.js';

const shop='11111111-1111-4111-8111-111111111111';
const actor='33333333-3333-4333-8333-333333333333';
const product='55555555-5555-4555-8555-555555555555';
const row='66666666-6666-4666-8666-666666666666';
const identity={shopId:shop,actorId:actor};
const line={rowId:row,productId:product,quantity:'2',unitCode:'PCS' as const};
const original={shopId:shop,id:product,name:'Rice',active:true,
  unitCode:'PCS' as const,unitPriceMinor:12500,trackStock:true,availableBaseUnits:5};
type G12=Pick<ReturnType<typeof createHeldCartClient>,'create'|'get'>;
function fixture(){
  const storage=new G15MemoryStore(),local=new G15LocalRepository(storage);
  let active=true,initialDrop=true,commitOnDrop=false,serverDiscarded=false;
  let fresh=[{...original}],server:DurableCartDto|null=null;
  let requests=0,inserts=0,reads=0;
  const client:G12={
    async create(shopId,draftId,raw){
      requests++;
      assert.equal(shopId,shop);
      if(serverDiscarded)
        throw new HeldCartClientError('CONFLICT',409,'DRAFT_ID_DISCARDED');
      const editor=parseHeldCartEditor(raw);
      const save=()=>{
        if(server){
          assert.equal(server.id,draftId);
          if(JSON.stringify(server.editor)!==JSON.stringify(editor))
            throw new HeldCartClientError('CONFLICT',409,'DRAFT_ID_COLLISION');
          return {draft:server,replayed:true};
        }
        const now='2026-11-16T00:00:00.000Z';
        server={id:draftId,shopId,ownerUserId:actor,revision:1,editor,
          createdAt:now,updatedAt:now,expiresAt:'2026-11-23T00:00:00.000Z',
          financialState:'DRAFT_ONLY',postingAllowed:false};
        inserts++;
        return {draft:server,replayed:false};
      };
      if(initialDrop){
        initialDrop=false;
        if(commitOnDrop)save();
        throw new Error('network ACK missing or process stopped');
      }
      return save();
    },
    async get(shopId,draftId){
      reads++;assert.equal(shopId,shop);
      if(!server||server.id!==draftId)
        throw new HeldCartClientError('NOT_FOUND',404,'DRAFT_NOT_FOUND');
      return server;
    }
  };
  const authority={
    currentIdentity:async()=>({...identity,authorized:active}),
    loadProducts:async()=>fresh.map(p=>({...p}))
  };
  const coordinator=()=>{const c=new G15DraftSyncCoordinator(
    new G15LocalRepository(storage),client,authority);c.bind(identity);return c;};
  const createUnknown=async()=>{
    const instance=coordinator();
    await local.cacheCatalog(identity,[original]);
    const draft=await instance.createOffline([line]);
    const review=await instance.prepareReview(draft.operationId);
    const attempt=await instance.confirmServerDraft(draft.operationId,review.reviewToken,
      {operatorConfirmed:true,priceChangeAcknowledged:true});
    assert.equal(attempt.status,'SYNC_OUTCOME_UNKNOWN');
    return draft.operationId;
  };
  return {local,coordinator,createUnknown,client,storage,
    get requests(){return requests;},get inserts(){return inserts;},
    get reads(){return reads;},get server(){return server;},
    setCommitOnDrop(value:boolean){commitOnDrop=value;},
    markDiscarded(){server=null;serverDiscarded=true;},
    setAuthorized(value:boolean){active=value;},
    setPrice(value:number){fresh=[{...fresh[0],unitPriceMinor:value}];},
    setStock(value:number){fresh=[{...fresh[0],availableBaseUnits:value}];}
  };
}
test('GET 404 is still UNKNOWN, never a free pass or second UUID',async()=>{
  const f=fixture(),id=await f.createUnknown();
  const resumed=f.coordinator();
  const outcome=await resumed.resolveUnknown(id);
  assert.equal(outcome.status,'SYNC_OUTCOME_UNKNOWN');
  if(outcome.status==='SYNC_OUTCOME_UNKNOWN')assert.equal(outcome.reason,'NOT_FOUND');
  assert.equal(f.requests,1);assert.equal(f.inserts,0);
  assert.equal((await f.local.get(identity,id))?.operationId,id);
});
test('explicit same-ID recovery after process kill uses exact editor and saves only G12 Hold',async()=>{
  const f=fixture(),id=await f.createUnknown();
  const restarted=f.coordinator();
  await assert.rejects(restarted.recoverUnknownSameId(id,false),/G15_CONFIRMATION_REQUIRED/);
  assert.equal(f.requests,1);
  const outcome=await restarted.recoverUnknownSameId(id,true);
  assert.equal(outcome.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(f.requests,2);assert.equal(f.inserts,1);
  assert.equal(f.server?.id,id);
  assert.equal(f.server?.postingAllowed,false);
  assert.equal(f.server?.financialState,'DRAFT_ONLY');
});
test('lost ACK but committed server draft is read and not posted again',async()=>{
  const f=fixture();f.setCommitOnDrop(true);
  const id=await f.createUnknown(),restarted=f.coordinator();
  const outcome=await restarted.recoverUnknownSameId(id,true);
  assert.equal(outcome.status,'CONFIRMED_SERVER_DRAFT');
  assert.equal(f.requests,1);assert.equal(f.inserts,1);
});
test('server terminal discard fence prevents same UUID replay after lost ACK',async()=>{
  const f=fixture();f.setCommitOnDrop(true);
  const id=await f.createUnknown();
  f.markDiscarded(); // separate device explicitly discarded its committed Hold
  const result=await f.coordinator().recoverUnknownSameId(id,true);
  assert.equal(result.status,'TERMINALLY_RETIRED');
  assert.equal((await f.local.get(identity,id))?.state,'TERMINALLY_RETIRED');
  assert.equal(f.requests,2);assert.equal(f.inserts,1);
  // Local reference can now be explicitly cleared without resurrecting server data.
  await f.coordinator().discard(id);
  assert.equal(await f.local.get(identity,id),null);
});
test('changed current price cannot reconstruct exact original editor; no replay',async()=>{
  const f=fixture(),id=await f.createUnknown();
  f.setPrice(13000);
  const recovered=f.coordinator();
  await assert.rejects(recovered.recoverUnknownSameId(id,true),/G15_REPLAY_EDITOR_MISMATCH/);
  assert.equal(f.requests,1);assert.equal(f.inserts,0);
  assert.equal((await f.local.get(identity,id))?.state,'SYNC_OUTCOME_UNKNOWN');
});
test('stock depleted after offline attempt blocks replay',async()=>{
  const f=fixture(),id=await f.createUnknown();
  f.setStock(0);
  await assert.rejects(f.coordinator().recoverUnknownSameId(id,true),/G15_REPLAY_PRODUCT_CONFLICT/);
  assert.equal(f.requests,1);
});
test('revoked actor cannot retry unknown draft even if original browser session was cached',async()=>{
  const f=fixture(),id=await f.createUnknown();
  f.setAuthorized(false);
  await assert.rejects(f.coordinator().recoverUnknownSameId(id,true),/G15_ACCESS_DENIED/);
  assert.equal(f.requests,1);
});
test('two devices manually recovering the same UUID create one server Hold',async()=>{
  const f=fixture(),id=await f.createUnknown();
  const first=f.coordinator(),second=f.coordinator();
  const outcome=await Promise.allSettled([
    first.recoverUnknownSameId(id,true),second.recoverUnknownSameId(id,true)
  ]);
  assert.equal(f.inserts,1);
  assert.equal(f.server?.id,id);
  assert.ok(outcome.some(result=>result.status==='fulfilled'&&
    result.value.status==='CONFIRMED_SERVER_DRAFT'));
  assert.equal((await f.local.get(identity,id))?.state,'CONFIRMED_SERVER_DRAFT');
});
test('MUS selected unit UUID+version remains local and cannot silently use base-unit price',async()=>{
  const f=fixture(),coordinator=f.coordinator();
  const selected=await coordinator.createOffline([{
    ...line,sellingUnitId:randomUUID(),sellingUnitRevision:3
  }]);
  assert.equal((await f.local.get(identity,selected.operationId))?.lines[0].sellingUnitRevision,3);
  const review=await coordinator.prepareReview(selected.operationId);
  assert.equal(review.issues.includes('MUS_UNIT_UNSUPPORTED'),true);
  assert.equal(review.blocking,true);
  const result=await coordinator.confirmServerDraft(selected.operationId,review.reviewToken,
    {operatorConfirmed:true,priceChangeAcknowledged:true});
  assert.equal(result.status,'REVIEW_REQUIRED');
  assert.equal(f.requests,0);
});
test('50 MUS rows with changed prices preserve all review issues under G12 client contract',async()=>{
  const {assessHeldCartRestore}=await import('../src/commerce/held-cart-contract.js');
  const {createHeldCartClient}=await import('../web/commerce/durable-held-cart-client.js');
  const id=randomUUID();
  const rows=Array.from({length:50},()=>({
    id:randomUUID(),productId:randomUUID(),sellingUnitId:randomUUID(),
    sellingUnitRevision:2,description:'Large MUS cart',quantity:'1',price:'10.00'
  }));
  const editor=parseHeldCartEditor({rows,customer:{name:'',phone:'',address:''},
    discountMode:'NONE',discountValue:'',method:'CASH'});
  const products=rows.map(row=>({shopId:shop,id:row.productId,name:'Large MUS cart',
    active:true,unitCode:'PCS' as const,unitPriceMinor:1200,
    trackStock:true,availableBaseUnits:9,stockOnHand:9,reservedPieces:0}));
  const review=assessHeldCartRestore(editor,shop,products);
  assert.ok(review.issues.length>100,'fixture must challenge the previous 100-issue limit');
  const dto={shopId:shop,id,ownerUserId:actor,revision:1,editor,
    createdAt:'2026-11-16T00:00:00Z',updatedAt:'2026-11-16T00:00:00Z',
    expiresAt:'2026-11-23T00:00:00Z',
    financialState:'DRAFT_ONLY' as const,postingAllowed:false as const};
  const client=createHeldCartClient(async()=>new Response(JSON.stringify({
    draft:dto,products,review
  }),{status:200,headers:{'content-type':'application/json'}}));
  const result=await client.restore(shop,id);
  assert.equal(result.review.issues.length,review.issues.length);
  assert.equal(result.review.postingAllowed,false);
});

test('shop/actor switch cannot enumerate or recover another actor draft',async()=>{
  const f=fixture(),id=await f.createUnknown();
  const another=new G15DraftSyncCoordinator(
    new G15LocalRepository(f.storage),f.client,{
      currentIdentity:async()=>({...identity,authorized:false}),
      loadProducts:async()=>[original]
    });
  another.bind({shopId:shop,actorId:'77777777-7777-4777-8777-777777777777'});
  assert.deepEqual(await another.list(),[]);
  await assert.rejects(another.recoverUnknownSameId(id,true),/G15_NOT_UNRESOLVED/);
  assert.equal(f.requests,1);
});
