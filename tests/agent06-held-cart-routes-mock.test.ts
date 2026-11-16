import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {HeldCartError} from '../src/commerce/held-cart-repository.js';
import {registerHeldCartRoutes} from '../src/commerce/held-cart-routes.js';

const shop=randomUUID(),otherShop=randomUUID(),user=randomUUID();
const actor={id:user,shopId:shop,role:'CASHIER',activeUntil:new Date('2099-01-01'),
  subscriptionMode:'ONGOING',subscriptionDisabledAt:null} as ShopActor;
const draft=()=>({
  rows:[{id:randomUUID(),description:'Test hold',quantity:'1',price:'10.00'}],
  customer:{name:'Customer',phone:'01700000000',address:''},
  discountMode:'NONE',discountValue:'',method:'CASH'
});
function harness(overrides:{
  authenticatedShop?:string;rejectedActive?:boolean;role?:'OWNER'|'CASHIER';
  enableG15?:boolean
}={}){
  const app=Fastify();
  const calls:Array<{sql:string;args:unknown[]}>= [];
  const records=new Map<string,any>();
  const discardedIds=new Set<string>();
  const createdIds=new Set<string>();
  let runCalls=0;
  const now=new Date('2026-11-11T12:00:00Z');
  const tx={async query(sql:string,args:unknown[]=[]){
    calls.push({sql,args});
    const ok=(rows:unknown[])=>({rows,rowCount:rows.length});
    if(sql.includes('JOIN memberships m ON m.shop_id=s.id')){
      return ok([{role:overrides.role??'CASHIER',active:true,
        subscription_mode:'ONGOING',subscription_disabled_at:null,active_until:new Date('2099-01-01')}]);
    }
    if(sql.includes("to_regclass('public.product_selling_units')"))return ok([{present:false}]);
    if(sql.includes("to_regclass('public.product_bundle_recipes')"))return ok([{present:false}]);
    if(sql.includes('pg_advisory_xact_lock'))return ok([]);
    if(sql.includes("set_config('app.g12_bearer_token'"))return ok([{set_config:''}]);
    if(sql.includes('FROM catalog_products')&&sql.includes('id=ANY')){
      return ok([{
        id:String((args[1] as string[])[0]),name:'Test hold',unit_code:'PCS',
        unit_price_minor:'1200',active:true,track_stock:true,
        stock_on_hand:'2',reserved_pieces:'1'
      }]);
    }
    if(sql.startsWith('SELECT count(*)::text'))return ok([{active_count:'0'}]);
    if(sql.startsWith('INSERT INTO audit_events')){
      if(args[2]==='HELD_CART_DISCARDED')discardedIds.add(String(args[3]));
      if(args[2]==='HELD_CART_CREATED')createdIds.add(String(args[3]));
      return ok([]);
    }
    if(sql.includes('FROM audit_events WHERE shop_id=$1 AND target_id=$2'))
      return ok(discardedIds.has(String(args[1]))?[{action:'HELD_CART_DISCARDED'}]:
        createdIds.has(String(args[1]))?[{action:'HELD_CART_CREATED'}]:[]);
    if(sql.includes('editor_json=$3::jsonb AS same_payload'))return ok([]);
    if(sql.startsWith('INSERT INTO commerce_held_carts')){
      const id=String(args[1]);
      const row={shop_id:String(args[0]),id,owner_user_id:String(args[2]),
        revision:1,editor_json:JSON.parse(String(args[3])),
        created_at:now,updated_at:now,expires_at:new Date(now.getTime()+7*86_400_000),db_now:now};
      records.set(id,row);return ok([row]);
    }
    if(sql.includes('FROM commerce_held_carts')&&sql.includes('ORDER BY updated_at DESC')){
      return ok([...records.values()]);
    }
    if(sql.startsWith('SELECT')&&sql.includes('FROM commerce_held_carts WHERE shop_id=$1 AND id=$2')){
      const found=records.get(String(args[1]));return ok(found?[found]:[]);
    }
    if(sql.startsWith('UPDATE commerce_held_carts')){
      const found=records.get(String(args[1]));
      if(!found||found.revision!==args[2])return ok([]);
      found.revision++;found.editor_json=JSON.parse(String(args[3]));return ok([found]);
    }
    if(sql.startsWith('DELETE FROM commerce_held_carts')){
      const id=String(args[1]),found=records.get(id);
      if(!found||found.revision!==args[2])return ok([]);
      records.delete(id);return ok([{id}]);
    }
    throw new Error('unrecognized isolated mock query '+sql);
  }} as unknown as PoolClient;
  registerHeldCartRoutes(app,{
    requireShop:async()=>({...actor,shopId:overrides.authenticatedShop??shop,role:overrides.role??'CASHIER'}),
    requireActive:()=>{if(overrides.rejectedActive)throw new HeldCartError(403,'SUBSCRIPTION_EXPIRED');},
    enableG15ReconnectProducts:overrides.enableG15===true,
    runShopTx:async<T>(_shop:string,run:(tx:PoolClient)=>Promise<T>)=>{runCalls++;return run(tx);}
  });
  return {app,calls,records,getRunCalls:()=>runCalls};
}
const url='/api/shops/'+shop+'/held-carts';

test('G12 opt-in API creates nonfinancial draft and returns no-store, without invoice POST',async()=>{
  const h=harness(),id=randomUUID();
  try{
    const result=await h.app.inject({method:'POST',url,payload:{id,editor:draft()}});
    assert.equal(result.statusCode,201,result.body);
    assert.match(result.headers['cache-control']??'',/no-store/);
    const body=result.json();
    assert.equal(body.draft.postingAllowed,false);
    assert.equal(body.draft.financialState,'DRAFT_ONLY');
    assert.equal(body.replayed,false);
    assert.ok(h.calls.every(c=>!/\bINSERT INTO (invoices|invoice_payments|stock_movements|refund_records)\b/i.test(c.sql)));
    const listed=await h.app.inject({method:'GET',url});
    assert.equal(listed.statusCode,200);
    assert.equal(listed.json().drafts.length,1);
    assert.equal(listed.json().postingAllowed,false);
  }finally{await h.app.close();}
});

test('G12 API read/update/discard uses same shop-scoped transaction adapter',async()=>{
  const h=harness(),id=randomUUID();
  try{
    const saved=await h.app.inject({method:'POST',url,payload:{id,editor:draft()}});
    assert.equal(saved.statusCode,201);
    const found=await h.app.inject({method:'GET',url:url+'/'+id});
    assert.equal(found.statusCode,200);
    assert.equal(found.json().draft.revision,1);
    const updated=await h.app.inject({method:'PUT',url:url+'/'+id,
      payload:{expectedRevision:1,editor:draft()}});
    assert.equal(updated.statusCode,200,updated.body);
    assert.equal(updated.json().draft.revision,2);
    const stale=await h.app.inject({method:'PUT',url:url+'/'+id,
      payload:{expectedRevision:1,editor:draft()}});
    assert.equal(stale.statusCode,409,stale.body);
    assert.equal(stale.json().code,'DRAFT_STALE_VERSION');
    const discarded=await h.app.inject({method:'DELETE',url:url+'/'+id,
      payload:{expectedRevision:2}});
    assert.equal(discarded.statusCode,200);
    assert.equal(discarded.json().discarded,true);
    const missing=await h.app.inject({method:'GET',url:url+'/'+id});
    assert.equal(missing.statusCode,404);
    assert.equal(h.getRunCalls(),6);
  }finally{await h.app.close();}
});


test('G12 restore-review targets selected product IDs beyond paginated cashier catalog',async()=>{
  const h=harness(),id=randomUUID(),productId=randomUUID();
  try{
    const editor=draft();
    const editorWithProduct={...editor,rows:editor.rows.map((row,index)=>
      index===0?{...row,productId}:row)};
    const created=await h.app.inject({method:'POST',url,
      payload:{id,editor:editorWithProduct}});
    assert.equal(created.statusCode,201,created.body);
    const review=await h.app.inject({method:'GET',url:url+'/'+id+'/restore-review'});
    assert.equal(review.statusCode,200,review.body);
    const body=review.json();
    assert.equal(body.draft.id,id);
    assert.equal(body.postingAllowed,undefined);
    assert.equal(body.review.postingAllowed,false);
    assert.equal(body.review.requiresFreshCheckoutQuote,true);
    assert.equal(body.products.length,1);
    assert.equal(body.products[0].id,productId);
    assert.equal(body.products[0].availableBaseUnits,1);
    assert.ok(body.review.issues.some((x:{code:string})=>x.code==='PRICE_CHANGED'));
    assert.ok(h.calls.some(x=>x.sql.includes('FROM catalog_products')&&
      JSON.stringify(x.args).includes(productId)));
    assert.ok(h.calls.every(x=>!(/INSERT INTO (invoices|invoice_payments|stock_movements|refund_records)/.test(x.sql))));
  }finally{await h.app.close();}
});

test('G12 invalid bodies fail closed without calling database',async()=>{
  const h=harness();
  try{
    const invalidId=await h.app.inject({method:'POST',url,
      payload:{id:'not-uuid',editor:draft()}});
    assert.equal(invalidId.statusCode,422);
    const injection=await h.app.inject({method:'POST',url,
      payload:{id:randomUUID(),editor:draft(),isPaid:true}});
    assert.equal(injection.statusCode,422);
    const invalidRevision=await h.app.inject({method:'DELETE',url:url+'/'+randomUUID(),
      payload:{expectedRevision:0}});
    assert.equal(invalidRevision.statusCode,422);
    assert.equal(h.getRunCalls(),0);
  }finally{await h.app.close();}
});

test('G12 forged route shop identity and expired subscription cannot mutate',async()=>{
  const wrong=harness({authenticatedShop:otherShop});
  try{
    const denied=await wrong.app.inject({method:'POST',url,payload:{id:randomUUID(),editor:draft()}});
    assert.equal(denied.statusCode,403);
    assert.equal(wrong.getRunCalls(),0);
  }finally{await wrong.app.close();}
  const suspended=harness({rejectedActive:true});
  try{
    const denied=await suspended.app.inject({method:'POST',url,payload:{id:randomUUID(),editor:draft()}});
    assert.equal(denied.statusCode,403);
    assert.equal(suspended.getRunCalls(),0);
  }finally{await suspended.app.close();}
});


test('G12 MUS identity and revision survive CAS; restore refuses legacy price conversion',async()=>{
  const h=harness(),draftId=randomUUID(),productId=randomUUID(),
    sellingUnitId=randomUUID(),input=draft();
  try{
    const first={...input,rows:[{...input.rows[0],productId,
      sellingUnitId,sellingUnitRevision:2}]};
    const created=await h.app.inject({method:'POST',url,payload:{id:draftId,editor:first}});
    assert.equal(created.statusCode,201,created.body);
    const review=await h.app.inject({method:'GET',url:url+'/'+draftId+'/restore-review'});
    assert.equal(review.statusCode,200,review.body);
    assert.ok(review.json().review.issues.some((i:{code:string})=>i.code==='MUS_UNIT_RECHECK'));
    assert.equal(review.json().review.postingAllowed,false);
    const updated={...first,rows:[{...first.rows[0],sellingUnitRevision:3}]};
    const changed=await h.app.inject({method:'PUT',url:url+'/'+draftId,
      payload:{expectedRevision:1,editor:updated}});
    assert.equal(changed.statusCode,200,changed.body);
    assert.equal(changed.json().draft.editor.rows[0].sellingUnitId,sellingUnitId);
    assert.equal(changed.json().draft.editor.rows[0].sellingUnitRevision,3);
    const conflict=await h.app.inject({method:'PUT',url:url+'/'+draftId,
      payload:{expectedRevision:1,editor:first}});
    assert.equal(conflict.statusCode,409,conflict.body);
    // Preserve legacy G12 unit-only editor drafts, while never accepting their
    // stale pack price as a checkout quote. G15 local sync requires ID+revision.
    const legacyId=randomUUID();
    const missingRevision=await h.app.inject({method:'POST',url,
      payload:{id:legacyId,editor:{...first,
        rows:[{...first.rows[0],sellingUnitRevision:undefined}]}}});
    assert.equal(missingRevision.statusCode,201,missingRevision.body);
    const legacyReview=await h.app.inject({method:'GET',url:url+'/'+legacyId+'/restore-review'});
    assert.equal(legacyReview.statusCode,200,legacyReview.body);
    assert.equal(legacyReview.json().review.postingAllowed,false);
    assert.ok(legacyReview.json().review.issues.some((i:{code:string})=>i.code==='UNIT_UNAVAILABLE'));
  }finally{await h.app.close();}
});

test('G15 exact-product reconnect lookup stays OFF unless separately enabled',async()=>{
  const off=harness();
  try{
    const response=await off.app.inject({method:'GET',
      url:url+'/reconnect-products?ids='+randomUUID()});
    assert.notEqual(response.statusCode,200);
  }finally{await off.app.close();}
});
test('G15 reconnect product evidence is authenticated, scoped, read-only and unpaged',async()=>{
  const h=harness({enableG15:true}),id=randomUUID();
  try{
    const found=await h.app.inject({method:'GET',url:url+'/reconnect-products?ids='+id});
    assert.equal(found.statusCode,200,found.body);
    assert.equal(found.json().products.length,1);
    assert.equal(found.json().products[0].id,id);
    assert.equal(found.json().products[0].shopId,shop);
    assert.equal(found.json().products[0].availableBaseUnits,1);
    assert.equal(found.json().postingAllowed,false);
    assert.equal(found.json().requiresFreshCheckoutQuote,true);
    assert.ok(h.calls.some(x=>x.sql.includes('JOIN memberships m')));
    assert.ok(h.calls.some(x=>x.sql.includes("set_config('app.g12_bearer_token'")));
    assert.equal(h.calls.some(x=>/INSERT INTO (invoices|invoice_payments|stock_movements)/.test(x.sql)),false);
  }finally{await h.app.close();}
});
test('G15 reconnect rejects cross-tenant actor and duplicate product IDs',async()=>{
  const denied=harness({enableG15:true,authenticatedShop:otherShop});
  try{
    const result=await denied.app.inject({method:'GET',
      url:url+'/reconnect-products?ids='+randomUUID()});
    assert.equal(result.statusCode,403);
  }finally{await denied.app.close();}
  const h=harness({enableG15:true}),id=randomUUID();
  try{
    const result=await h.app.inject({method:'GET',
      url:url+'/reconnect-products?ids='+id+','+id});
    assert.equal(result.statusCode,422,result.body);
  }finally{await h.app.close();}
});
