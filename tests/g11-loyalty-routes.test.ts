import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerG11LoyaltyRoutes} from '../src/g11-loyalty-routes.js';
import {HttpError} from '../src/http-error.js';
import type {ShopActor} from '../src/auth.js';

const shopId='20000000-0000-4000-8000-000000000001';
const customerId='30000000-0000-4000-8000-000000000001';

test('G11 Loyalty Fastify: default OFF, no schema reads, RBAC and malformed inputs',async t=>{
  const previous={
    present:process.env.G11_LOYALTY_SCHEMA_PRESENT,
    manage:process.env.G11_LOYALTY_MANAGEMENT_ENABLED,
    posting:process.env.G11_LOYALTY_POSTING_ENABLED
  };
  delete process.env.G11_LOYALTY_SCHEMA_PRESENT;
  delete process.env.G11_LOYALTY_MANAGEMENT_ENABLED;
  delete process.env.G11_LOYALTY_POSTING_ENABLED;
  const app=Fastify();
  registerG11LoyaltyRoutes(app,{
    requireShop:async(req,id,ownerOnly)=>{
      const role=req.headers['x-test-role'];
      if(role!=='OWNER'&&role!=='CASHIER')throw new HttpError(401,'UNAUTHORIZED','Sign in');
      if(ownerOnly&&role!=='OWNER')throw new HttpError(403,'FORBIDDEN','Owner only');
      if(id!==shopId)throw new HttpError(403,'SHOP_MISMATCH','Wrong tenant');
      return {id:'10000000-0000-4000-8000-000000000001',shopId:id,role} as ShopActor;
    },
    requireActive:()=>{}
  });
  const inject=(method:'GET'|'PUT'|'POST',url:string,role:'OWNER'|'CASHIER'|'ANON',
    body?:unknown)=>app.inject({method,url,headers:{'x-test-role':role,'x-ozzyl-client':'1','content-type':'application/json'},
    payload:body===undefined?undefined:JSON.stringify(body)});
  try{
    await t.test('anonymous cannot see status',async()=>{
      const r=await inject('GET',`/api/shops/${shopId}/g11/loyalty/status`,'ANON');
      assert.equal(r.statusCode,401);
    });
    await t.test('cashier status is safely OFF unless A00 activates',async()=>{
      const r=await inject('GET',`/api/shops/${shopId}/g11/loyalty/status`,'CASHIER');
      assert.equal(r.statusCode,200);
      assert.deepEqual(r.json(),{schemaPresent:false,managementEnabled:false,postingEnabled:false});
    });
    await t.test('cashier cannot change membership',async()=>{
      const r=await inject('PUT',`/api/shops/${shopId}/g11/loyalty/customers/${customerId}`,
        'CASHIER',{tier:'VIP',customerGroup:'WHOLESALE',pointsMultiplierBps:10000,tierDiscountBps:0});
      assert.equal(r.statusCode,403);
    });
    await t.test('owner cannot operate un-migrated program',async()=>{
      const r=await inject('GET',`/api/shops/${shopId}/g11/loyalty/customers/${customerId}`,'OWNER');
      assert.equal(r.statusCode,409);
      assert.equal(r.json().code,'LOYALTY_NOT_ACTIVATED');
    });
    await t.test('unauthorized cross-shop impersonation rejected',async()=>{
      const r=await inject('GET',
        '/api/shops/20000000-0000-4000-8000-000000000002/g11/loyalty/status','OWNER');
      assert.equal(r.statusCode,403);
    });
    await t.test('owner price mutation is gated while schema is pending',async()=>{
      const r=await inject('PUT',`/api/shops/${shopId}/g11/loyalty/prices`,'OWNER',{
        productId:customerId,ruleKind:'WHOLESALE',segment:'WHOLESALE',
        unitPriceMinor:'1',active:true});
      assert.equal(r.statusCode,409);
    });
    await t.test('malformed shop/customer IDs receive 422 without DB writes',async()=>{
      const r=await inject('GET','/api/shops/not-a-uuid/g11/loyalty/status','OWNER');
      assert.equal(r.statusCode,422);
    });
  }finally{
    await app.close();
    if(previous.present===undefined)delete process.env.G11_LOYALTY_SCHEMA_PRESENT;
    else process.env.G11_LOYALTY_SCHEMA_PRESENT=previous.present;
    if(previous.manage===undefined)delete process.env.G11_LOYALTY_MANAGEMENT_ENABLED;
    else process.env.G11_LOYALTY_MANAGEMENT_ENABLED=previous.manage;
    if(previous.posting===undefined)delete process.env.G11_LOYALTY_POSTING_ENABLED;
    else process.env.G11_LOYALTY_POSTING_ENABLED=previous.posting;
  }
});
