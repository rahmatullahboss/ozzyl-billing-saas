import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DealerAuthorityRevoked,DealerDatabaseUnavailable,isSeparateDealerDatabaseTarget,
  isDealerAuthorityEvidence,withDealerAuthorityTx,closeDealerPool
} from '../src/dealer/platform-db.js';

const app='postgres://ozzyl_app:app-secret@127.0.0.1:55492/ozzyl_billing';
const owner='postgres://ozzyl_owner:owner-secret@127.0.0.1:55492/ozzyl_billing';
const cash='postgres://ozzyl_cash_qa:cash-secret@127.0.0.1:55492/ozzyl_billing';
const good='postgres://ozzyl_dealer_qa:unique-secret@127.0.0.1:55492/ozzyl_billing';
const targets={databaseUrl:app,ownerUrl:owner,cashRefundDatabaseUrl:cash};
const actorId='8a772708-5c68-4fd2-95b4-7dd81017c70a';
const dealerId='73ef85e1-e447-4bda-8aad-1253a36f83a9';
const tokenHash='a'.repeat(64);

test('Dealer DB connection can only target same database via distinct login',()=>{
  assert.equal(isSeparateDealerDatabaseTarget(good,targets),true);
  assert.equal(isSeparateDealerDatabaseTarget(good,{...targets,ownerUrl:null}),true);
  assert.equal(isSeparateDealerDatabaseTarget(owner,{...targets,ownerUrl:null}),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('127.0.0.1','127.0.0.2'),{...targets,ownerUrl:null}),false);
  assert.equal(isSeparateDealerDatabaseTarget(null,targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(app,targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(owner,targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(cash,targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('ozzyl_dealer_qa','ozzyl_dealer_platform'),targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('unique-secret',''),targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('55492','55493'),targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('ozzyl_billing','postgres'),targets),false);
  assert.equal(isSeparateDealerDatabaseTarget(good.replace('127.0.0.1','127.0.0.2'),targets),false);
  assert.equal(isSeparateDealerDatabaseTarget('not-an-url',targets),false);
});

test('Dealer authority evidence is strict: no header/client fake ID or token',()=>{
  const admin={kind:'PLATFORM_ADMIN' as const,actorId,tokenHash};
  const dealer={kind:'DEALER_MEMBER' as const,actorId,tokenHash,dealerId};
  assert.equal(isDealerAuthorityEvidence(admin),true);
  assert.equal(isDealerAuthorityEvidence(dealer),true);
  assert.equal(isDealerAuthorityEvidence({...admin,tokenHash:'bad'}),false);
  assert.equal(isDealerAuthorityEvidence({...admin,actorId:'client-supplied'}),false);
  assert.equal(isDealerAuthorityEvidence({...dealer,dealerId:'foreign-shop'}),false);
});

test('Unconfigured platform pool never opens an app/owner DB fallback',async()=>{
  await assert.rejects(withDealerAuthorityTx({
    kind:'PLATFORM_ADMIN',actorId,tokenHash:'forged'
  },async()=>{throw Error('UNEXPECTED_DATABASE_CALLBACK');}),DealerAuthorityRevoked);
  if(!process.env.DEALER_PLATFORM_ENABLED||process.env.DEALER_PLATFORM_ENABLED!=='true'){
    await assert.rejects(withDealerAuthorityTx({
      kind:'PLATFORM_ADMIN',actorId,tokenHash
    },async()=>{throw Error('UNEXPECTED_DATABASE_CALLBACK');}),DealerDatabaseUnavailable);
  }
  await closeDealerPool();
});
