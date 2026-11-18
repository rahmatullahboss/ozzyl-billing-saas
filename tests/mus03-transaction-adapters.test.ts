import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  executePhysicalPackCommand
} from '../src/commerce/mus03-pack-transactions.js';
import {assertPhysicalPackWriterSafeTx} from '../src/commerce/mus03-pack-safety.js';
import {
  lockAndQuoteBundle
} from '../src/commerce/mus03-bundle-checkout-adapter.js';
const shop=randomUUID(),user=randomUUID(),item=randomUUID();
const soap='11111111-1111-4111-8111-111111111111';
const shampoo='22222222-2222-4222-8222-222222222222';
const recipe='33333333-3333-4333-8333-333333333333';
const reason='Approved warehouse handling operation';
const actor={id:user,shopId:shop};
const member={role:'OWNER',active:true,subscription_mode:'ONGOING',
  active_until:new Date(Date.now()+86400_000),subscription_disabled_at:null};

class PackFakeTx{
  member:Record<string,unknown>|null=member;
  physical='120';reserved='0';sealed='10';loose='0';revision=0;
  events:any[]=[];writes=0;movement:any=null;
  serialSchema=true;serialSchemaPartial=false;serialTracked=false;serialUnits=false;
  g16Schema=true;g16Active=false;
  async query(sql:string,params:any[]=[]):Promise<any>{
    const rows=(arr:any[])=>({rows:arr,rowCount:arr.length});
    if(sql.includes("to_regclass('public.electronics_product_profiles')"))
      return rows([{profiles:this.serialSchema,serialUnits:this.serialSchema&&!this.serialSchemaPartial,
        authority:this.g16Schema}]);
    if(sql.includes('FROM g16_shop_authority'))
      return rows([{mode:this.g16Active?'ACTIVE':'LEGACY'}]);
    if(sql.includes('FROM electronics_product_profiles'))
      return rows([{serial_tracking_enabled:this.serialTracked}]);
    if(sql.includes('FROM electronics_serial_units'))
      return rows([{present:this.serialUnits}]);
    if(sql.includes('FROM memberships'))return rows(this.member?[this.member]:[]);
    if(sql.includes('FROM catalog_products')&&sql.includes('FOR UPDATE'))
      return rows([{id:item,track_stock:true,stock_on_hand:this.physical,reserved_pieces:this.reserved}]);
    if(sql.includes('FROM product_pack_allocations')&&sql.includes('FOR UPDATE'))
      return rows([{enabled:true,sealed_pack_count:this.sealed,loose_base_units:this.loose,
        base_units_per_sealed_pack:'12',revision:String(this.revision)}]);
    if(sql.includes('FROM product_pack_events')&&sql.includes('idempotency_key='))
      return rows(this.events.filter(x=>x.idempotencyKey===params[1]).map(x=>({
        id:x.id,request_hash:x.hash,result_json:x.plan
      })));
    if(sql.includes('FROM product_pack_events')&&sql.includes('reverses_event_id='))
      return rows(this.events.filter(x=>x.reversesId===params[1]));
    if(sql.includes('FROM product_pack_events')&&sql.includes('AND id=$3'))
      return rows(this.events.filter(x=>x.id===params[2]).map(x=>({
        id:x.id,kind:x.plan.kind,pack_count:x.plan.packCount,
        before_state:x.plan.before,after_state:x.plan.after
      })));
    if(sql.includes('SELECT stock_on_hand::text FROM catalog_products'))
      return rows([{stock_on_hand:this.physical}]);
    if(sql.includes('FROM stock_movements'))
      return rows(this.movement&&this.movement.id===params[1]&&
        this.movement.productId===params[2]&&this.movement.delta===params[3]
        ?[{id:this.movement.id}]:[]);
    if(sql.includes('UPDATE product_pack_allocations')){
      assert.equal(String(this.revision),String(params[4]));
      this.sealed=params[2];this.loose=params[3];this.revision++;this.writes++;
      return rows([{revision:String(this.revision)}]);
    }
    if(sql.includes('INSERT INTO product_pack_events')){
      this.events.push({id:params[0],idempotencyKey:params[4],hash:params[5],
        plan:JSON.parse(params[14]),reversesId:params[13]});
      return rows([]);
    }
    throw new Error('UNEXPECTED_QUERY '+sql.slice(0,160));
  }
}
test('PostgreSQL adapter shape: owner open remains reclassification, records journal and idem replay',async()=>{
  const tx=new PackFakeTx();
  const input={productId:item,kind:'OPEN' as const,packCount:'1',reason,
    idempotencyKey:'packopen-approved-0001'};
  const first=await executePhysicalPackCommand(tx as never,actor as never,input);
  assert.equal(first.plan.stockBaseDelta,'0');
  assert.equal(tx.physical,'120');assert.equal(tx.sealed,'9');
  assert.equal(tx.loose,'12');assert.equal(tx.events.length,1);
  const again=await executePhysicalPackCommand(tx as never,actor as never,input);
  assert.equal(again.replayed,true);assert.equal(tx.writes,1);
  await assert.rejects(executePhysicalPackCommand(tx as never,actor as never,{
    ...input,packCount:'2'
  }),/PACK_IDEMPOTENCY_MISMATCH/);
});
test('PostgreSQL adapter shape: owner revoked, existing reservation, and missing canonical writer fail closed',async()=>{
  const denied=new PackFakeTx();denied.member={...member,role:'CASHIER'};
  await assert.rejects(executePhysicalPackCommand(denied as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,idempotencyKey:'pack-revoked-000001'
  }),/PACK_OWNER_REQUIRED/);
  assert.equal(denied.writes,0);
  const reserved=new PackFakeTx();reserved.reserved='1';
  await assert.rejects(executePhysicalPackCommand(reserved as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,idempotencyKey:'pack-reserved-00001'
  }),/PACK_RESERVATION_ALLOCATION_REQUIRED/);
  assert.equal(reserved.events.length,0);
  const expired=new PackFakeTx();
  await assert.rejects(executePhysicalPackCommand(expired as never,actor as never,{
    productId:item,kind:'EXPIRE',packCount:'1',reason,idempotencyKey:'pack-expired-00001'
  }),/PACK_CANONICAL_LOSS_WRITER_REQUIRED/);
  assert.equal(expired.writes,0);
});
test('PostgreSQL adapter shape: loss posts via one canonical writer and captures signed movement evidence',async()=>{
  const tx=new PackFakeTx();
  const result=await executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'DAMAGE_STOCK',packCount:'2',reason,
    idempotencyKey:'pack-damage-000001'
  },async(_db,loss)=>{
    assert.equal(loss.baseUnitsLost,'24');
    assert.equal(loss.expectedPhysicalBefore,'120');
    // Simulate the AFTER UPDATE stock trigger: the canonical loss writer moves
    // sealed allocation in the same transaction, then the adapter verifies it.
    tx.physical=loss.expectedPhysicalAfter;
    tx.sealed=String(Number(tx.sealed)-2);tx.revision++;
    const movementId=randomUUID();
    tx.movement={id:movementId,productId:item,delta:'-24'};
    return {movementId};
  });
  assert.equal(result.plan.after.physicalBaseUnits,'96');
  assert.equal(tx.loose,'0');assert.equal(tx.sealed,'8');
  assert.equal(tx.events.length,1);
});
test('PostgreSQL adapter shape: authorized correction is append-only and disallows repeat reversal',async()=>{
  const tx=new PackFakeTx();
  const first=await executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,
    idempotencyKey:'pack-original-0001'
  });
  const second=await executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'REVERSE',packCount:'1',reason,
    idempotencyKey:'pack-reverse-0001',originalEventId:first.eventId
  });
  assert.equal(second.plan.after.sealedPackCount,'10');
  assert.equal(tx.events.length,2);
  await assert.rejects(executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'REVERSE',packCount:'1',reason,
    idempotencyKey:'pack-reverse-0002',originalEventId:first.eventId
  }),/PACK_ALREADY_REVERSED/);
});
test('P0: serial-tracked pack opening cannot invent sealed or loose serial allocation',async()=>{
  const tx=new PackFakeTx();tx.serialTracked=true;
  await assert.rejects(executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,
    idempotencyKey:'p0-serial-open-reject-0001'
  }),/PACK_SERIAL_UNIT_MAPPING_REQUIRED/);
  assert.equal(tx.physical,'120');assert.equal(tx.sealed,'10');
  assert.equal(tx.events.length,0);assert.equal(tx.writes,0);
});
test('P0: revoked serial tracking with existing units still blocks repack',async()=>{
  const tx=new PackFakeTx();tx.serialTracked=false;tx.serialUnits=true;
  await assert.rejects(executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'REPACK',packCount:'1',reason,
    idempotencyKey:'p0-serial-repack-0001'
  }),/PACK_SERIAL_UNIT_MAPPING_REQUIRED/);
  assert.equal(tx.events.length,0);assert.equal(tx.writes,0);
});
test('P0: G16 ACTIVE and incomplete serial schema refuse the legacy pack writer',async()=>{
  const active=new PackFakeTx();active.g16Active=true;
  await assert.rejects(executePhysicalPackCommand(active as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,
    idempotencyKey:'p0-g16-pack-fence-0001'
  }),/PACK_G16_LOCATION_WRITER_REQUIRED/);
  assert.equal(active.events.length,0);
  const broken=new PackFakeTx();broken.serialSchemaPartial=true;
  await assert.rejects(assertPhysicalPackWriterSafeTx(broken as never,shop,item),
    /PACK_SERIAL_SCHEMA_INCOMPLETE/);
});
test('P0: legacy single-shop pack remains usable without optional G16 or serial tables',async()=>{
  const tx=new PackFakeTx();tx.serialSchema=false;tx.g16Schema=false;
  const saved=await executePhysicalPackCommand(tx as never,actor as never,{
    productId:item,kind:'OPEN',packCount:'1',reason,
    idempotencyKey:'p0-legacy-pack-open-0001'
  });
  assert.equal(saved.plan.stockBaseDelta,'0');
  assert.equal(tx.physical,'120');assert.equal(tx.sealed,'9');assert.equal(tx.loose,'12');
});
function bundleTx(overrides:{stock?:Record<string,string>;count?:number;active?:boolean;role?:string}={}){
 const logs:string[]=[];
 const recipeRow={id:recipe,version:'2',active:overrides.active??true,
   kind:'FIXED',unit_price_minor:'25000',component_count:overrides.count??2};
 const components=[
  {product_id:shampoo,selling_unit_id:'55555555-5555-4555-8555-555555555555',
   selling_unit_version:'1',selling_unit_code:'PCS',quantity_per_bundle:'1',
   base_units_per_selling_unit:'1',allocated_price_minor_per_bundle:'10000'},
  {product_id:soap,selling_unit_id:'44444444-4444-4444-8444-444444444444',
   selling_unit_version:'2',selling_unit_code:'PCS',quantity_per_bundle:'2',
   base_units_per_selling_unit:'1',allocated_price_minor_per_bundle:'15000'}
 ];
 return {
  logs,
  tx:{async query(sql:string,params:any[]=[]):Promise<any>{
    const rows=(list:any[])=>({rows:list,rowCount:list.length});
    if(sql.includes('FROM memberships'))return rows([{...member,role:overrides.role??'CASHIER'}]);
    if(sql.includes('FROM product_bundle_recipes'))return rows([recipeRow]);
    if(sql.includes('FROM product_bundle_components'))return rows(components);
    if(sql.includes('FROM catalog_products')){
      logs.push(params[1]);
      const n=overrides.stock?.[params[1]]??'100';
      return rows([{id:params[1],active:true,track_stock:true,
        stock_on_hand:n,reserved_pieces:'0'}]);
    }
    throw Error('UNEXPECTED_QUERY '+sql);
  }}
 };
}
test('versioned bundle quote locks products once in sorted order and does not write stock',async()=>{
  const fake=bundleTx();
  const result=await lockAndQuoteBundle(fake.tx as never,actor as never,
    {recipeId:recipe,recipeVersion:'2',bundleQuantity:'2'});
  assert.deepEqual(fake.logs,[soap,shampoo]);
  assert.equal(result.snapshot.totalMinor,'50000');
  assert.deepEqual(result.snapshot.stockTotals,[
    {productId:soap,totalBaseUnits:'4'},
    {productId:shampoo,totalBaseUnits:'2'}
  ]);
});
test('bundle quote fails all-or-nothing when a component is short, recipe incomplete or actor revoked',async()=>{
  const short=bundleTx({stock:{[shampoo]:'0'}});
  await assert.rejects(lockAndQuoteBundle(short.tx as never,actor as never,
    {recipeId:recipe,recipeVersion:'2',bundleQuantity:'2'}),/BUNDLE_COMPONENT_OUT_OF_STOCK/);
  const incomplete=bundleTx({count:3});
  await assert.rejects(lockAndQuoteBundle(incomplete.tx as never,actor as never,
    {recipeId:recipe,recipeVersion:'2',bundleQuantity:'1'}),/BUNDLE_RECIPE_COMPONENT_DRIFT/);
  assert.equal(incomplete.logs.length,0);
  const revoked=bundleTx({role:'GUEST'});
  await assert.rejects(lockAndQuoteBundle(revoked.tx as never,actor as never,
    {recipeId:recipe,recipeVersion:'2',bundleQuantity:'1'}),/BUNDLE_FORBIDDEN/);
  assert.equal(revoked.logs.length,0);
});
