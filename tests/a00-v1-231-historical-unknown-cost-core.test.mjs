import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const source=path=>readFileSync(join(root,path),'utf8');

test('frozen 231 core includes distinct genuine historical unknown-cost case',()=>{
 const runner=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const id=runner.indexOf("id:'G16_HISTORICAL_UNKNOWN_COST'");
 const next=runner.indexOf('\n ],\n security:[',id);
 assert.ok(id>0&&next>id,'Case must belong to core phase');
 const spec=runner.slice(id,next);
 for(const fragment of [
  "command:'scripts/a00-v1-231-g16-partial-returns-qa.mjs'",
  "flag:'A00_G16_231_PAID_MIXED_PARTIAL_QA'",
  "flags:['A00_G16_231_UNKNOWN_HISTORICAL_COST_QA']",
  "'A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS'",
  "'A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS'"
 ])assert.ok(spec.includes(fragment),'Missing original 231 PG18 acceptance '+fragment);
 assert.equal((runner.match(/id:'G16_HISTORICAL_UNKNOWN_COST'/g)||[]).length,1);
 assert.match(runner,/finalIndependentAgent5Certified:false/);
 assert.match(runner,/ownerEstateAttestation:false/);
 assert.match(runner,/productionDeploymentAuthorized:false/);
});

test('historical source posts real sale before reading original immutable COGS events',()=>{
 const qa=source('scripts/a00-v1-231-g16-partial-returns-qa.mjs');
 assert.match(qa,/if\(process\.env\.A00_G16_231_UNKNOWN_HISTORICAL_COST_QA==='YES'\)/);
 for(const part of [
  "assert.notEqual(process.env.A00_G16_231_LEGACY_STOCK_GUARD_QA,'YES'",
  "POST", // Original Fastify authenticated fixture path is used for the sale
  "const historicalSale=await post('/bills'",
  "historicalReplay.json().id,historicalSale.json().id",
  'h.cost_minor,null',
  'h.unknown_base,3',
  'h.unknown_after,3',
  "A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS"
 ])assert.ok(qa.includes(part),'Missing fail-closed provenance assertion '+part);
 assert.doesNotMatch(qa,/DISABLE TRIGGER|SET session_replication_role/i);
});
