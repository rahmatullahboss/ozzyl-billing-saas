/**
 * Actual restricted-login authority revocation race on disposable G11 PG18.
 * Prove FOR SHARE-locked live Platform Admin grant cannot be disabled midway
 * through a transaction; once revoked, the NEXT request must be denied.
 */
import assert from 'node:assert/strict';
import pg from 'pg';
import {setTimeout as sleep} from 'node:timers/promises';
import {sessionTokenHash} from '../src/auth.js';
import {
  withDealerAuthorityTx,DealerAuthorityRevoked,closeDealerPool
} from '../src/dealer/platform-db.js';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.DEALER_PLATFORM_ENABLED,'true');
const ownerTarget=new URL(process.env.DATABASE_OWNER_URL??'');
const dealerTarget=new URL(process.env.DEALER_DATABASE_URL??'');
assert.equal(ownerTarget.hostname,'127.0.0.1');
assert.equal(dealerTarget.hostname,'127.0.0.1');
assert.equal(ownerTarget.pathname,dealerTarget.pathname);
assert.notEqual(ownerTarget.username,dealerTarget.username);
const actorId=process.env.OZZYL_G11_SYNTH_ACTOR??'';
const token=process.env.OZZYL_G11_SYNTH_TOKEN??'';
const hash=process.env.OZZYL_G11_SYNTH_HASH??'';
assert.match(actorId,/^[0-9a-f-]{36}$/i);
assert.ok(token.length>32);
assert.equal(sessionTokenHash(token),hash);
const auth={kind:'PLATFORM_ADMIN',actorId,tokenHash:hash};

const owner=new pg.Client({
  connectionString:ownerTarget.toString(),connectionTimeoutMillis:2500
});
let entered=()=>{};
const enteredHandler=new Promise(resolve=>{entered=resolve;});
let raced=false;
try{
  await owner.connect();
  const prior=await owner.query(
    'SELECT enabled FROM public.platform_admins WHERE user_id=$1',[actorId]);
  assert.equal(prior.rows[0]?.enabled,true);
  const inFlight=withDealerAuthorityTx(auth,async tx=>{
    entered();
    await tx.query('SELECT pg_sleep(0.42)');
    return 'AUTHORIZED_BEFORE_REVOCATION';
  });
  await enteredHandler;
  let updateDone=false;
  const revoke=owner.query(
    'UPDATE public.platform_admins SET enabled=false WHERE user_id=$1',[actorId])
    .then(value=>{updateDone=true;return value;});
  await sleep(80);
  assert.equal(updateDone,false,
    'Admin revoke incorrectly bypassed an in-flight FOR SHARE authority lock');
  assert.equal(await inFlight,'AUTHORIZED_BEFORE_REVOCATION');
  const changed=await revoke;
  assert.equal(changed.rowCount,1);
  const after=await owner.query(
    'SELECT enabled FROM public.platform_admins WHERE user_id=$1',[actorId]);
  assert.equal(after.rows[0]?.enabled,false);
  await assert.rejects(
    withDealerAuthorityTx(auth,async _tx=>'SHOULD_NEVER_RUN'),
    error=>error instanceof DealerAuthorityRevoked
  );
  raced=true;
}finally{
  await owner.end().catch(()=>undefined);
  await closeDealerPool();
}
assert.ok(raced);
console.log(JSON.stringify({
  status:'G11_PLATFORM_ADMIN_REVOKE_RACE_PASS',
  ongoingAuthorizedTxLockHeld:true,
  revokeWaitedForCommit:true,
  freshRequestAfterRevokeDenied:true,
  productionDatabaseMutated:false
}));
