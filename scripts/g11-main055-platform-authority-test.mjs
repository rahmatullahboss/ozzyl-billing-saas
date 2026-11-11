/**
 * QA-only child for the restored-production-copy 052 platform-role drill.
 * Runs with synthetic actor/credential in a disposable Docker PG18 instance.
 * No real operator identity, session or production credential is exported.
 */
import assert from 'node:assert/strict';
import {withDealerAuthorityTx,DealerAuthorityRevoked,closeDealerPool}
  from '../src/dealer/platform-db.js';

const mode=process.argv[2];
assert.ok(['authorized','no-member','disabled-admin','expired-session'].includes(mode));
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.DEALER_PLATFORM_ENABLED,'true');
const actorId=process.env.OZZYL_G11_SYNTH_ACTOR;
const tokenHash=process.env.OZZYL_G11_SYNTH_HASH;
const memberId=process.env.OZZYL_G11_SYNTH_DEALER;
assert.match(actorId??'',/^[0-9a-f-]{36}$/i);
assert.match(tokenHash??'',/^[a-f0-9]{64}$/i);
assert.match(memberId??'',/^[0-9a-f-]{36}$/i);

let callbackCalled=false;
try{
  const evidence=mode==='no-member'
    ?{kind:'DEALER_MEMBER',actorId,tokenHash,dealerId:memberId}
    :{kind:'PLATFORM_ADMIN',actorId,tokenHash};
  if(mode==='authorized'){
    const result=await withDealerAuthorityTx(evidence,async tx=>{
      callbackCalled=true;
      const row=await tx.query("SELECT count(*)::int AS total FROM public.dealers");
      return row.rows[0].total;
    });
    assert.ok(Number.isInteger(result));
    assert.equal(callbackCalled,true);
  }else{
    await assert.rejects(
      withDealerAuthorityTx(evidence,async()=>{
        callbackCalled=true;return 'SHOULD_NOT_RUN';
      }),DealerAuthorityRevoked);
    assert.equal(callbackCalled,false);
  }
  console.log(JSON.stringify({status:'G11_PLATFORM_052_AUTHORITY_TEST_PASS',mode,
    callbackRan:callbackCalled,productionMutation:false}));
}finally{await closeDealerPool();}
