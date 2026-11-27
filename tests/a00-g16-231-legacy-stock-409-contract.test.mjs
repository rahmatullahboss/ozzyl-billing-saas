import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const source=p=>readFileSync(join(root,p),'utf8');

test('G16 active stock adjustment is validated before legacy cached idempotency response',()=>{
 const app=source('src/app.ts');
 const start=app.indexOf("app.post('/api/shops/:shopId/products/:productId/stock'");
 const next=app.indexOf("app.get('/api/shops/:shopId/label-settings'",start);
 assert.ok(start>=0&&next>start);
 const route=app.slice(start,next);
 const authorized=route.indexOf("membership.rows[0].role!=='OWNER'");
 const authority=route.indexOf("await assertG16OriginalStockFlowSupportedTx(tx,shopId,'MANUAL_STOCK_ADJUSTMENT')");
 const replay=route.indexOf('if(idem.rows[0].response_json)');
 const write=route.indexOf("UPDATE catalog_products SET stock_on_hand");
 assert.ok(authorized>=0&&authority>authorized&&replay>authority&&write>replay,
  'Real route must validate owner and G16 ACTIVE before cached replay and physical update');
 assert.ok(route.includes("if(idem.rows[0].request_hash!==hash)"));
 const compatibility=source('src/branch/g16-stock-compatibility.ts');
 assert.ok(compatibility.includes("MANUAL_STOCK_ADJUSTMENT:'G16_MANUAL_STOCK_LOCATION_WRITER_REQUIRED'"));
 assert.ok(compatibility.includes("throw new HttpError(409,codes[operation]"));
});

test('PostgreSQL retains final ACTIVE legacy stock fence; only QA overlay exercises real serial/cost rollback',()=>{
 const sql=source('sql/candidates/g16_location_runtime_UNNUMBERED.sql');
 assert.ok(sql.includes("G16_LEGACY_STOCK_WRITER_FENCED"));
 assert.ok(sql.includes("ERRCODE='42501'"));
 const qa=source('scripts/a00-v1-231-g16-partial-returns-qa.mjs');
 for(const part of [
  "A00_G16_231_LEGACY_STOCK_GUARD_QA",
  "A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS",
  "legacyReplay.statusCode,409",
  "legacyIdem.rows[0].n,0",
  "assert.deepEqual(costAfter.rows,costBefore.rows)",
  "AGENT6_G16_230_DISPOSABLE_CLEANUP PASS",
  "A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS"
 ])assert.ok(qa.includes(part),'Missing fail-closed original PG18 QA receipt '+part);
 const frozen=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 assert.ok(frozen.includes("flags:['A00_G16_231_LEGACY_STOCK_GUARD_QA']"));
 assert.ok(frozen.includes("'A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS'"));
 assert.doesNotMatch(sql,/DISABLE TRIGGER/);
});
