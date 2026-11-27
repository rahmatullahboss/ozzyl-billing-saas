import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const read=f=>readFileSync(join(root,f),'utf8');
const post=read('src/warranty-exchange-routes.ts');
const routes=read('src/warranty-routes.ts');
const qa=read('scripts/a00-v1-231-warranty-cash-role-tenant-qa.mjs');

test('POST protected warranty exchange checks shop-scoped claim before idempotency and location/finance',()=>{
 const start=post.indexOf("app.post('/api/shops/:shopId/warranty/claims/:claimId/exchange'");
 const end=post.indexOf('const requiresCash=',start);
 assert.ok(start>0&&end>start);
 const flow=post.slice(start,end);
 const auth=flow.indexOf('await d.recheckWrite(tx,actor)');
 const owned=flow.indexOf('SELECT id FROM warranty_claims WHERE shop_id=$1 AND id=$2');
 const fail=flow.indexOf("d.fail(404,'G16_WARRANTY_CLAIM_NOT_FOUND'");
 const key=flow.indexOf('INSERT INTO idempotency_keys');
 const evidence=flow.indexOf('readG16WarrantyReplacementPreflightTx');
 assert.ok(auth>0&&owned>auth&&fail>owned&&key>fail&&evidence>key,
  'Foreign claim must be denied before key or replacement location validation');
 assert.ok(flow.includes('[shopId,claimId]'));
});
test('GET owner warranty preview checks tenant claim before location and never writes',()=>{
 const start=routes.indexOf("app.get('/api/shops/:shopId/warranty/claims/:claimId/replacement-preflight'");
 const end=routes.indexOf("app.get('/api/shops/:shopId/warranty/claims/:claimId/events'",start);
 assert.ok(start>0&&end>start);
 const flow=routes.slice(start,end);
 const auth=flow.indexOf('await recheckWrite(tx,actor)');
 const owned=flow.indexOf('SELECT id FROM warranty_claims WHERE shop_id=$1 AND id=$2');
 const fail=flow.indexOf("fail(404,'G16_WARRANTY_CLAIM_NOT_FOUND'");
 const preview=flow.indexOf('return readG16WarrantyReplacementPreflightTx');
 assert.ok(auth>0&&owned>auth&&fail>owned&&preview>fail);
 assert.doesNotMatch(flow,/\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO|FROM|public\.)/i);
});
test('real 231 PG18 source-owned authenticated fixture requires foreign POST and GET 404 with zero finance effects',()=>{
 assert.match(qa,/A00_G16_231_CASH_ROLE_TENANT_QA/);
 assert.match(qa,/foreignClaim\.statusCode,404/);
 assert.match(qa,/foreignPreview\.statusCode,404/);
 assert.match(qa,/G16_WARRANTY_CLAIM_NOT_FOUND/);
 assert.match(qa,/wrongCashier\.statusCode,403/);
 assert.match(qa,/assert\.deepEqual\(await facts\(\),beforeAuthDenied\)/);
 assert.match(qa,/A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS/);
 assert.match(qa,/A00_231_ORIGINAL_PARTIAL_WRITER_STALE_EPOCH_AND_WRONG_ACTOR_42501_NO_EFFECT_PASS/);
 assert.match(qa,/A00_231_ORIGINAL_PARTIAL_WRITER_FOREIGN_SCOPE_AND_FORGED_SESSION_42501_PASS/);
 assert.match(qa,/A00_231_FUNDED_CASH_UNKNOWN_SHIFT_23514_ORIGINAL_ROLLBACK_PASS/);
 assert.match(qa,/A00_231_FUNDED_CASH_OPEN_OTHER_BRANCH_SHIFT_23514_NO_EFFECT_PASS/);
 assert.match(qa,/secondDrawer.statusCode,201/);
 assert.match(qa,/assert.deepEqual\(await facts\(\),beforeWrongBranch\)/);
 assert.match(qa,/G16_FUNDED_CASH_SHIFT_OWNER_INVALID/);
 assert.match(qa,/assert.deepEqual\(await facts\(\),beforeWrongShift\)/);
 assert.match(qa,/G16_PARTIAL_RETURN_PRINCIPAL_DENIED/);
 assert.match(qa,/assert.deepEqual\(await facts\(\),beforePrincipal\)/);
 assert.match(qa,/originalPartialCommand/);
 assert.match(qa,/G16_PARTIAL_RETURN_EPOCH_CHANGED/);
 assert.match(qa,/assert.deepEqual\(await facts\(\),beforeActorEpoch\)/);
 assert.doesNotMatch(qa,/ALTER TABLE|GRANT INSERT|GRANT UPDATE|DROP TABLE/i);
});
