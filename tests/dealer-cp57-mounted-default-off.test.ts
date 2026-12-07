import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildApp} from '../src/app.js';

// Staged Dealer V1 is integrated into the same Fastify application, but every
// privileged/PII path is closed independently of environment runtime flags.
test('CP57 production-app Dealer endpoints are mounted fail-closed by default',async()=>{
  const app=await buildApp();
  try{
    const publicInfo=await app.inject({method:'GET',url:'/api/public/dealer-program'});
    assert.equal(publicInfo.statusCode,200,publicInfo.body);
    assert.equal(publicInfo.json().available,false);
    assert.equal(publicInfo.json().applicationEnabled,false);
    assert.equal(publicInfo.json().dealerPortalEnabled,false);
    const closed=[
      {method:'GET',url:'/api/platform/dealers'},
      {method:'GET',url:'/api/platform/dealer-applications'},
      {method:'GET',url:'/api/platform/dealer-commission-settings'},
      {method:'POST',url:'/api/platform/dealer-commission-settings',payload:{}},
      {method:'POST',url:'/api/platform/dealer-commission-settings/preview',payload:{}},
      {method:'GET',url:'/api/dealer/me'},
      {method:'GET',url:'/api/dealer/commissions'},
      {method:'GET',url:'/api/dealer/payouts'},
      {method:'GET',url:'/api/platform/dealer-net-commission-readiness?limit=20'},
      {method:'GET',url:'/api/platform/saas-refund-review-case-sources?limit=20'},
      {method:'POST',url:'/api/platform/saas-refund-review-cases',payload:{}},
      {method:'GET',url:'/api/platform/saas-settlement-proof-request-sources?limit=20'},
      {method:'POST',url:'/api/platform/saas-settlement-proof-requests',payload:{}},
      {method:'GET',url:'/api/platform/saas-settlement-evidence-review?limit=20'},
      {method:'POST',url:'/api/platform/saas-settlement-evidence-submissions',payload:{}},
      {method:'GET',url:'/api/platform/saas-evidence-independent-review?limit=20'},
      {method:'POST',url:'/api/platform/saas-evidence-independent-reviews',payload:{}},
      {method:'GET',url:'/api/platform/saas-provider-auth-risk-readiness?limit=20'},
      {method:'POST',url:'/api/platform/dealers',payload:{}},
      {method:'POST',url:'/api/dealer/leads',payload:{}},
      {method:'POST',url:'/api/platform/shop-attributions/transfer',payload:{}},
      {method:'POST',url:'/api/public/dealer-applications',payload:{}}
    ] as const;
    for(const call of closed){
      const result=await app.inject({...call,headers:{'x-ozzyl-client':'1'}});
      assert.equal(result.statusCode,503,call.method+' '+call.url+': '+result.body);
      assert.equal(result.json().code,'DEALER_NOT_AVAILABLE');
    }
  }finally{await app.close()}
});