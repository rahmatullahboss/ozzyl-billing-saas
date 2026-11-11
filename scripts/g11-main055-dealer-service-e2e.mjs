/**
 * CP71 real service path QA: only the disposable PG18 restored-production copy.
 * Verifies the complete registration -> approval -> member read -> suspension
 * lifecycle through independently authenticated Dealer/Platform DB sessions.
 *
 * Required secrets / synthetic identity are generated INSIDE the disposable
 * preflight, never committed, echoed or shared with real production sessions.
 */
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {registerDealerRoutes} from '../src/dealer/dealer-routes.js';
import {randomUUID} from 'node:crypto';
import {dealerService} from '../src/dealer/dealer-service.js';
import {closeDealerPool,DealerAuthorityRevoked} from '../src/dealer/platform-db.js';
import {pool} from '../src/db.js';
import {sessionTokenHash} from '../src/auth.js';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.DEALER_PLATFORM_ENABLED,'true');
const appUrl=new URL(process.env.DATABASE_URL??''),dealerUrl=new URL(process.env.DEALER_DATABASE_URL??'');
assert.equal(appUrl.hostname,'127.0.0.1');
assert.equal(dealerUrl.hostname,'127.0.0.1');
assert.equal(appUrl.pathname,dealerUrl.pathname);
assert.notEqual(appUrl.username,dealerUrl.username);
const actorId=process.env.OZZYL_G11_SYNTH_ACTOR??'';
const token=process.env.OZZYL_G11_SYNTH_TOKEN??'';
const hash=process.env.OZZYL_G11_SYNTH_HASH??'';
assert.match(actorId,/^[0-9a-f-]{36}$/i);
assert.ok(token.length>32);
assert.equal(sessionTokenHash(token),hash);

const request=(dealerId)=>({
  cookies:{ozzyl_session:token},
  headers:dealerId?{'x-dealer-id':dealerId}:{
    'x-user-id':randomUUID(),'x-shop-id':randomUUID()
  }
});
const service=dealerService({adminEnabled:true,portalEnabled:true});
const nonce=randomUUID().replace(/-/g,'');
const reason='G11 disposable isolated Dealer authorization QA';
let registeredId=null;
let phase='initial-list';
try{
  const list=await service.dealers(request(),undefined,5,'ALL');
  assert.ok(Array.isArray(list.dealers));
  phase='register';
  const created=await service.registerDealer(request(),{
    displayName:'G11 QA Dealer '+nonce.slice(0,4),
    legalName:'G11 QA Registered Dealer Company',
    phone:'+8801711111111',email:'g11-'+nonce.slice(0,8)+'@example.invalid',
    reason,requestKey:'G11Reg'+nonce
  });
  assert.equal(created.status,'PENDING');
  registeredId=created.dealerId;
  phase='approve';
  const approved=await service.approveDealer(request(),registeredId,{
    userId:actorId,reason,requestKey:'G11Approve'+nonce
  });
  assert.equal(approved.status,'ACTIVE');

  phase='member-read';
  const member=await service.dealerMe(request(registeredId));
  assert.equal(member.dealerId,registeredId);
  assert.equal(member.user.id,actorId);
  phase='member-shops';
  const shops=await service.shops(request(registeredId),undefined,5);
  assert.ok(Array.isArray(shops.shops));
  assert.equal(shops.shops.length,0);

  // Actual HTTP read entrypoints: own dealer succeeds, foreign dealer fails.
  phase='http-route-authority';
  const api=Fastify({logger:false});
  await api.register(cookie);
  registerDealerRoutes(api,{adminEnabled:true,portalEnabled:true});
  try{
    const headers={cookie:'ozzyl_session='+token,'x-dealer-id':registeredId};
    const admin=await api.inject({method:'GET',url:'/api/platform/dealers',
      headers:{cookie:'ozzyl_session='+token}});
    assert.equal(admin.statusCode,200);
    const mine=await api.inject({method:'GET',url:'/api/dealer/me',headers});
    assert.equal(mine.statusCode,200);
    assert.equal(mine.json().dealerId,registeredId);
    const other=await api.inject({method:'GET',url:'/api/dealer/me',
      headers:{...headers,'x-dealer-id':randomUUID()}});
    assert.equal(other.statusCode,403);
  }finally{await api.close();}

  // Supplied header cannot impersonate a different dealer.
  phase='foreign-dealer-denial';
  await assert.rejects(service.dealerMe(request(randomUUID())),
    (e)=>e instanceof DealerAuthorityRevoked);

  phase='suspend';
  const suspended=await service.suspendDealer(request(),registeredId,{
    reason,requestKey:'G11Suspend'+nonce
  });
  assert.equal(suspended.status,'SUSPENDED');
  phase='revoked-member';
  await assert.rejects(service.dealerMe(request(registeredId)),
    (e)=>e instanceof DealerAuthorityRevoked);

  console.log(JSON.stringify({
    status:'G11_CP71_DEALER_SERVICE_E2E_PASS',
    flow:['list','register','approve','member-read','member-shops',
      'http-admin-list','http-own-member-read','http-foreign-member-denied',
      'foreign-dealer-denied','suspend','revoked-denied'],
    loginCredentialExported:false,productionDatabaseMutated:false
  }));
}catch(error){
  const rawCode=String(error?.code??'UNKNOWN');
  const code=/^[A-Z0-9_]{1,48}$/.test(rawCode)?rawCode:'UNKNOWN';
  console.error('G11_SERVICE_TEST_FAILURE:'+phase+':'+code);
  throw error;
}finally{
  await closeDealerPool();
  await pool.end();
}
