import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const file=p=>readFileSync(join(root,p),'utf8');
const corrective='sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql';

test('marketing writer drops raw global shops/memberships access in additive reviewed corrective SQL',()=>{
 const sql=file(corrective);
 assert.match(sql,/GRANT SELECT ON (?:public\.)?pos_sms_owner_membership TO ozzyl_marketing_writer/i);
 assert.match(sql,/REVOKE SELECT ON (?:public\.)?shops,\s*(?:public\.)?memberships FROM ozzyl_marketing_writer/i);
 assert.match(sql,/CREATE OR REPLACE FUNCTION (?:public\.)?g11_campaign_insert_owner\(\)/i);
 assert.match(sql,/FROM (?:public\.)?pos_sms_owner_membership/i);
 assert.match(sql,/G11_MARKETING_OWNER_SCOPE_ACL_UNSAFE/);
 assert.doesNotMatch(sql,/GRANT\s+(?:ALL|SELECT)\s+ON\s+(?:public\.)?(?:shops|memberships)\b/i);
});

test('marketing writer actions read owner authority only from existing scoped POS SMS owner view',()=>{
 for(const [name,find] of [
 ['src/g11-campaign-store.ts',/SELECT ['"]?OWNER['"]? AS role FROM pos_sms_owner_membership/],
 ['src/g11-durable-schedule.ts',/FROM pos_sms_owner_membership/],
 ['src/g11-campaign-control.ts',/FROM pos_sms_owner_membership/],
 ['src/g11-shop-dispatch-policy.ts',/FROM pos_sms_owner_membership/]
 ]) {
  const source=file(name);
  assert.match(source,find,name);
  assert.doesNotMatch(source,/FROM memberships\b/,name);
 }
});
