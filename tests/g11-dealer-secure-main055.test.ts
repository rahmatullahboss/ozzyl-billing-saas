import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Fastify from 'fastify';
import {registerDealerRoutes} from '../src/dealer/dealer-routes.js';
import {dealerIntakeReady,dealerService} from '../src/dealer/dealer-service.js';
import {dealerAuthorityForRequest} from '../src/dealer/dealer-auth.js';
import {cookieName,sessionTokenHash} from '../src/auth.js';
import type {FastifyRequest} from 'fastify';

test('canonical 055 Dealer public PII submission remains closed, even all flags',async()=>{
  const flags={
    publicEnabled:true,applicationEnabled:true,portalEnabled:true,adminEnabled:true,
    privacyLegalApproved:true,abuseControlsVerified:true,
    approvedPrivacyVersion:'dealer-inquiry-v1-2026-11-07',
    fingerprintSecret:'h'.repeat(50),applicationRetentionDays:7
  };
  assert.equal(dealerIntakeReady(flags),false);
  const service=dealerService(flags);
  assert.equal(service.getProgram().applicationEnabled,false);
  await assert.rejects(service.submitApplication({} as never),
    (error:unknown)=>(error as {code?:string}).code==='DEALER_NOT_AVAILABLE');
});

test('default Dealer HTTP routes remain visible only as disabled public program',async()=>{
  const app=Fastify({logger:false});
  registerDealerRoutes(app,{});
  try{
    const publicProgram=await app.inject({method:'GET',url:'/api/public/dealer-program'});
    assert.equal(publicProgram.statusCode,200);
    const publicData=publicProgram.json();
    assert.equal(publicData.applicationEnabled,false);
    assert.equal(publicData.dealerPortalEnabled,false);
    for(const {method,url} of [
      {method:'POST',url:'/api/public/dealer-applications'},
      {method:'GET',url:'/api/dealer/me'},
      {method:'GET',url:'/api/dealer/shops'},
      {method:'GET',url:'/api/platform/dealers'},
      {method:'POST',url:'/api/platform/dealers'}
    ] as const){
      const reply=await app.inject({method,url,
        headers:method==='POST'?{'content-type':'application/json'}:{},
        payload:method==='POST'?{}:undefined});
      assert.equal(reply.statusCode,503,method+' '+url+': '+reply.body);
      assert.ok(!reply.body.includes('password_hash'));
    }
  }finally{await app.close();}
});

test('authenticated Dealer authority uses HttpOnly session cookie, not header actor',()=>{
  const token='synthetic-server-session-token';
  const request=({cookies:{[cookieName]:token},
    headers:{'x-dealer-id':'forged-selector','x-user-id':'attacker'}}) as unknown as FastifyRequest;
  const actorId='8a772708-5c68-4fd2-95b4-7dd81017c70a';
  const dealerId='73ef85e1-e447-4bda-8aad-1253a36f83a9';
  assert.deepEqual(dealerAuthorityForRequest(request,actorId),
    {kind:'PLATFORM_ADMIN',actorId,tokenHash:sessionTokenHash(token)});
  assert.deepEqual(dealerAuthorityForRequest(request,actorId,dealerId),
    {kind:'DEALER_MEMBER',actorId,tokenHash:sessionTokenHash(token),dealerId});
  assert.throws(()=>dealerAuthorityForRequest({...request,cookies:{}} as FastifyRequest,actorId),
    (error:unknown)=>(error as {statusCode?:number}).statusCode===401);
});

test('all Dealer SQL reads must be inside Platform-authenticated transaction',()=>{
  const source=readFileSync(new URL('../src/dealer/dealer-repository.ts',import.meta.url),'utf8');
  const service=readFileSync(new URL('../src/dealer/dealer-service.ts',import.meta.url),'utf8');
  const auth=readFileSync(new URL('../src/dealer/dealer-auth.ts',import.meta.url),'utf8');
  const app=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
  assert.doesNotMatch(source,/from ['"]\.\.\/db\.js['"]/);
  assert.doesNotMatch(source,/\bpool\.(?:query|connect)\b|\btx\?\?pool\b/);
  assert.match(source,/return withDealerAuthorityTx\(evidence,/);
  assert.doesNotMatch(service,/requireDealerTx|requirePlatformAdminTx/);
  assert.match(auth,/withDealerAuthorityTx\(evidence,/);
  // Official app enables only the authenticated admin control plane from the dedicated runtime switch.
  assert.match(app,/registerDealerRoutes\(app,\{adminEnabled:config\.dealerPlatformEnabled&&!!config\.dealerDatabaseUrl\}\);/);
});
