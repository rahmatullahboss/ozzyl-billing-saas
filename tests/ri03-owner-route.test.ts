import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  registerCustomerIntelligenceRoutes,type CustomerIntelligenceRouteDeps
} from '../src/customer-intelligence-routes.js';
import type {CustomerIntelligenceResponse} from '../shared/customer-intelligence-contract.js';

const shopId='eb9cd94d-65cc-4102-a2c6-fb9ae916ef11';
const ownerId='fc74de75-a32e-4906-8439-e5023a22b5c6';
const empty:CustomerIntelligenceResponse={
  segment:'top',windowDays:null,page:1,limit:20,total:'0',customers:[],
  segmentBasis:'ALL_TIME_POSTED_ONLY',windowBasis:'DHAKA_SALE_DATE_AS_OF_CURRENT_CREDIT',
  coverage:{complete:true,unlinkedInvoiceCount:'0',unlinkedRefundEventCount:'0',
    invalidPostedCreditInvoiceCount:'0',note:null}
};

test('RI03 C10: route rejects anonymous 401 and Cashier/unrelated tenant 403 before finance service',async()=>{
  const app=Fastify();
  let actor:string|null=null,role:string|null=null,calls=0;
  const deps:CustomerIntelligenceRouteDeps={
    currentActor:async()=>actor?{id:actor}:null,
    currentMember:async()=>role?{role}:null,
    load:async()=>{calls++;return empty;}
  };
  registerCustomerIntelligenceRoutes(app,deps);
  try{
    const path='/api/shops/'+shopId+'/customers/intelligence';
    const anonymous=await app.inject({method:'GET',url:path});
    assert.equal(anonymous.statusCode,401);
    assert.equal(calls,0);
    actor=ownerId;role='CASHIER';
    assert.equal((await app.inject({method:'GET',url:path})).statusCode,403);
    role=null;
    assert.equal((await app.inject({method:'GET',url:path})).statusCode,403);
    assert.equal(calls,0);
    role='OWNER';
    const owner=await app.inject({method:'GET',url:path+'?segment=repeat&windowDays=30'});
    assert.equal(owner.statusCode,200);
    assert.equal(calls,1);
    assert.equal((await app.inject({method:'GET',url:path+'?windowDays=45'})).statusCode,422);
    assert.equal(calls,1);
  }finally{await app.close();}
});

test('RI03 Owner scoped endpoint validates UUID and enforces pagination bounds',async()=>{
  const app=Fastify();
  registerCustomerIntelligenceRoutes(app,{
    currentActor:async()=>({id:ownerId}),
    currentMember:async()=>({role:'OWNER'}),
    load:async()=>empty
  });
  try{
    assert.equal((await app.inject({method:'GET',
      url:'/api/shops/not-a-uuid/customers/intelligence'})).statusCode,422);
    assert.equal((await app.inject({method:'GET',
      url:'/api/shops/'+shopId+'/customers/intelligence?limit=100000'})).statusCode,422);
  }finally{await app.close();}
});
