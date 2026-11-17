import test from 'node:test';
import assert from 'node:assert/strict';
import {readDurableHeldCartRestore} from '../src/commerce/held-cart-repository.js';

const shop='11111111-1111-4111-8111-111111111111';
const actorId='22222222-2222-4222-8222-222222222222';
const cart='33333333-3333-4333-8333-333333333333';
const line='44444444-4444-4444-8444-444444444444';
const product='55555555-5555-4555-8555-555555555555';
const unit='66666666-6666-4666-8666-666666666666';
const actor={id:actorId,shopId:shop,role:'OWNER'} as const;
const draft={rows:[{id:line,description:'Soap',quantity:'1',price:'150.00',
  productId:product,sellingUnitId:unit,sellingUnitRevision:4,
  sellingPriceMode:'RETAIL'}],
  customer:{name:'',phone:'',address:''},discountMode:'NONE',discountValue:'',
  method:'CASH'};

class FakeHeldTx{
  constructor(readonly revision:number,readonly unitShop=shop){}
  async query(sql:string,params:unknown[]=[]){
    const rows=(values:unknown[])=>({rows:values,rowCount:values.length});
    if(sql.includes('FROM shops s JOIN memberships m'))
      return rows([{role:'OWNER',active:true,active_until:new Date('2099-01-01'),
        subscription_mode:'ONGOING',subscription_disabled_at:null}]);
    if(sql.includes('FROM commerce_held_carts'))
      return rows([{
        shop_id:shop,id:cart,owner_user_id:actorId,revision:1,editor_json:draft,
        created_at:new Date('2026-11-17'),updated_at:new Date('2026-11-17'),
        expires_at:new Date('2099-01-01'),db_now:new Date('2026-11-17')
      }]);
    if(sql.includes('FROM catalog_products'))
      return rows([{id:product,name:'Soap',unit_code:'PCS',
        unit_price_minor:'15000',active:true,track_stock:true,
        stock_on_hand:'120',reserved_pieces:'0'}]);
    if(sql.includes('to_regclass'))
      return rows([{present:true}]);
    if(sql.includes('FROM product_selling_units')){
      assert.equal(params[0],shop);
      return rows(this.unitShop===shop?[{id:unit,product_id:product,
        active:true,version:this.revision}]:[]);
    }
    throw new Error('UNEXPECTED_QUERY '+sql);
  }
}
test('G12 restored unit version unchanged still requires new canonical posting quote',async()=>{
  const result=await readDurableHeldCartRestore(new FakeHeldTx(4) as never,actor as never,cart);
  assert.equal(result.review.postingAllowed,false);
  assert(result.review.issues.some(i=>i.code==='MUS_UNIT_RECHECK'));
  assert(!result.review.issues.some(i=>i.code==='UNIT_VERSION_CHANGED'));
});
test('G12 old cart version is explicitly stale, not silently repriced as a new pack',async()=>{
  const result=await readDurableHeldCartRestore(new FakeHeldTx(5) as never,actor as never,cart);
  assert.equal(result.review.postingAllowed,false);
  assert(result.review.issues.some(i=>i.code==='UNIT_VERSION_CHANGED'&&i.rowId===line));
});
test('G12 cross-shop unit is unavailable even if a remembered ID looks valid',async()=>{
  const result=await readDurableHeldCartRestore(new FakeHeldTx(4,'99999999-9999-4999-8999-999999999999') as never,actor as never,cart);
  assert.equal(result.review.postingAllowed,false);
  assert(result.review.issues.some(i=>i.code==='UNIT_UNAVAILABLE'));
});
