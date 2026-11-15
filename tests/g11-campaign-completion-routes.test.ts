import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerG11MarketingScheduleRoutes} from '../src/g11-marketing-schedule-routes.js';

const shop='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const campaign='33333333-3333-4333-8333-333333333333';
const owner='44444444-4444-4444-8444-444444444444';
const url=(id:string)=>'/api/shops/'+id+'/g11/campaigns/'+campaign+'/cancel';
test('Owner-only cancellation, CSRF, cross-shop denial, and no billing writes',async()=>{
  const app=Fastify({logger:false});
  let calls=0;
  registerG11MarketingScheduleRoutes(app,{
    principal:async(_request,shopId)=>shopId===shop?owner:null,
    schedule:async()=>{throw Error('G11_TEST_SCHEDULE_NOT_EXPECTED');},
    cancel:async(shopId,userId,campaignId)=>{
      assert.equal(shopId,shop);assert.equal(userId,owner);
      assert.equal(campaignId,campaign);calls++;
      return {campaignId,status:'CANCELLED',suppressedQueuedCount:3,
        releasedReservedMinor:'150',inFlightCount:1,sendingEnabled:false};
    }
  });
  try{
    const csrf=await app.inject({method:'POST',url:url(shop),payload:{}});
    assert.equal(csrf.statusCode,403);
    assert.equal(csrf.json().code,'G11_CSRF_DENIED');
    assert.equal(calls,0);
    const denied=await app.inject({method:'POST',url:url(other),
      headers:{'x-ozzyl-client':'1'},payload:{}});
    assert.equal(denied.statusCode,401);
    assert.equal(calls,0);
    const ok=await app.inject({method:'POST',url:url(shop),
      headers:{'x-ozzyl-client':'1'},payload:{}});
    assert.equal(ok.statusCode,200);
    assert.deepEqual(ok.json(),{campaignId:campaign,status:'CANCELLED',
      suppressedQueuedCount:3,releasedReservedMinor:'150',
      inFlightCount:1,sendingEnabled:false});
    assert.equal(calls,1);
    const invalid=await app.inject({method:'POST',
      url:'/api/shops/not-a-uuid/g11/campaigns/'+campaign+'/cancel',
      headers:{'x-ozzyl-client':'1'},payload:{}});
    assert.equal(invalid.statusCode,422);
    assert.equal(calls,1);
  }finally{await app.close();}
});
