import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const raw=p=>readFileSync(join(root,p));
const source=p=>raw(p).toString('utf8');

test('old sealed custody SQL is excluded; only reviewed original transfer-compatible successor #124 is proposed',()=>{
 const manifest=JSON.parse(source('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 const oldPath='sql/candidates/serial_p0_sealed_sale_custody_UNNUMBERED.sql';
 const newPath='sql/candidates/serial_p0_sealed_sale_transfer_compat_UNNUMBERED.sql';
 assert.ok(!manifest.forward.some(x=>x.sourcePath===oldPath));
 const replacement=manifest.forward.filter(x=>x.sourcePath===newPath);
 assert.equal(replacement.length,1);
 assert.equal(replacement[0].proposedNumber,124);
 assert.equal(createHash('sha256').update(raw(newPath)).digest('hex'),replacement[0].sha256);
 assert.match(source(newPath),/Supersedes serial_p0_sealed_sale_custody_UNNUMBERED.sql/);
 assert.match(source(newPath),/g16_serial_assert_custody_conservation/);
 assert.match(source(newPath),/SERIAL_TRANSFER_STILL_IN_CUSTODY/);
});

test('real original source-owned transfer/return PG18 tests and frozen core preserve release HOLD',()=>{
 const qa=source('scripts/a00-v1-231-g16-sealed-transfer-qa.mjs');
 for(const term of [
  "A00_G16_231_SEALED_TRANSFER_QA",
  "A00_SEALED_TRANSFER_QA:'YES'",
  "A00_SEALED_TRANSFER_ONLY_QA:'YES'",
  "'intact carton transfer, original receipt identity, split denial and reverse transit'",
  'A00_G16_231_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS',
  'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS',
  "const original=readFileSync",
 ]){if(term==="const original=readFileSync")continue;assert.ok(qa.includes(term),term);}
 assert.match(qa,/original=readFileSync/);
 const original=source('scripts/agent-a-sealed-sales-pg18-qa.ts');
 for(const term of [
  "const partial=await post(current.path+'/dispatch'",
  'assert.equal(partial.statusCode,409',
  "current.path+'/receipts'",
  "back.path+'/return-receipts'",
  'assert.deepEqual(await balances()'
 ])assert.ok(original.includes(term),'Missing real original scenario '+term);
 const frozen=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 assert.ok(frozen.includes("id:'G16_SEALED_CARTON_TRANSFER'"));
 assert.ok(frozen.includes("flag:'A00_G16_231_SEALED_TRANSFER_QA'"));
 assert.ok(frozen.includes("'A00_G16_231_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS'"));
 assert.ok(frozen.includes('finalIndependentAgent5Certified:false'));
 assert.ok(frozen.includes('productionDeploymentAuthorized:false'));
});
