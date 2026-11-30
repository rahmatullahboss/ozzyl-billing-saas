/**
 * A00 authenticated original G16 paid mixed partial return on complete
 * proposed 231 PG18 schema. Original source fixture assertions remain intact.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.A00_G16_231_PAID_MIXED_PARTIAL_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'Existing DB prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const file=join(root,'scripts','.a00-g16-231-paid-partial-'+randomBytes(7).toString('hex')+'.mjs');
const labels=[
 'new group metadata FORCE RLS, app no DML, definer restricted',
 'authentic sealed carton, four boxes, and loose GRN',
 'tracked same-line mixed whole packs and remaining reservation cancellation'
];
let source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(a,b){assert.equal(source.split(a).length,2,'Original G16 wrapper source changed: '+a.slice(0,80));source=source.replace(a,b)}
once('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);');
once('assert.equal(names.length,230);','assert.equal(names.length,231);');
once('"ledgerEntries":230','"ledgerEntries":231');
once("assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,231);");
once("original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
 "original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')");
const pattern=/const selected=\[[\s\S]*?\];\ntry\{/;
assert.equal((source.match(pattern)||[]).length,1,'Original selected list changed');
source=source.replace(pattern,'const selected='+JSON.stringify(labels)+';\ntry{');
once('AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
 'A00_G16_231_AUTHENTICATED_PAID_MIXED_PARTIAL_PASS');
once('fullNumberedSchema:230','fullNumberedSchema:231');

if(process.env.A00_G16_231_LEGACY_STOCK_GUARD_QA==='YES'){
 const target="const adapted=original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')";
 assert.equal(source.split(target).length,2,'Source-owned original fixture adapter moved');
 const audit=[
 " const legacyStockAnchor=' assert.equal((await facts()).physical,13);';",
 " assert.equal(original.split(legacyStockAnchor).length,2,'Original GRN fixture moved');",
 " const extra=[",
 "  '  const legacyBefore=await facts();',",
 "  '  const costBefore=await scope(app,tx=>tx.query(\"SELECT on_hand_base,unknown_base,known_asset_minor,version FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2\",[shop,product]));',",
 "  '  const legacyKey=key();',",
 "  '  const legacyPayload={kind:\"IN\",quantity:\"1\",reason:\"Denied legacy stock adjustment on G16 ACTIVE serial tracked product\"};',",
 "  '  const legacyResult=await post(\"/products/\"+product+\"/stock\",legacyPayload,legacyKey);',",
 "  '  assert.equal(legacyResult.statusCode,409,legacyResult.body);',",
 "  '  assert.equal(legacyResult.json().code,\"G16_MANUAL_STOCK_LOCATION_WRITER_REQUIRED\");',",
 "  '  const legacyReplay=await post(\"/products/\"+product+\"/stock\",legacyPayload,legacyKey);',",
 "  '  assert.equal(legacyReplay.statusCode,409,legacyReplay.body);',",
 "  '  assert.equal(legacyReplay.json().code,\"G16_MANUAL_STOCK_LOCATION_WRITER_REQUIRED\");',",
 "  '  const legacyIdem=await scope(app,tx=>tx.query(\"SELECT count(*)::int AS n FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3\",[shop,\"stock_adjust_\"+owner+\"_\"+product,legacyKey]));',",
 "  '  assert.equal(legacyIdem.rows[0].n,0);',",
 "  '  assert.deepEqual(await facts(),legacyBefore);',",
 "  '  const costAfter=await scope(app,tx=>tx.query(\"SELECT on_hand_base,unknown_base,known_asset_minor,version FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2\",[shop,product]));',",
 "  '  assert.deepEqual(costAfter.rows,costBefore.rows);',",
 "  '  console.log(\"A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS\");'",
 " ].join('\\n');",
 " const probed=original.replace(legacyStockAnchor,legacyStockAnchor+'\\n'+extra);",
 " const adapted=probed.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')"
 ].join('\n');
 source=source.replace(target,audit);
 const summaryAnchor=" assert.equal(cases.length,selected.length);";
 assert.equal(source.split(summaryAnchor).length,2,'Original source-owned agent6 summary moved');
 source=source.replace(summaryAnchor,[
  "  assert.match(output,/A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS/);",
  "  console.log('A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS');",
  "  assert.equal(cases.length,selected.length);"
 ].join('\n'));
}

if(process.env.A00_G16_231_UNKNOWN_HISTORICAL_COST_QA==='YES'){
  assert.notEqual(process.env.A00_G16_231_LEGACY_STOCK_GUARD_QA,'YES','Run the two independent adaptations separately');
  const target="const adapted=original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')";
  assert.equal(source.split(target).length,2,'Original source fixture adapter moved');
  const varAnchor="const serials=Array.from({length:13},(_,i)=>'AGENT-A-PACK-'+i+'-'+randomUUID().toUpperCase());";
  const authorityAnchor=" await tx.query(\"INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-origin-empty','qa-origin-evidence')\",[shop]);";
  const historyAnchor=" assert.equal((await facts()).physical,13);";
  const seed=" await tx.query(\"INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Legacy pre-cost evidence QA',100,true,true,5,0,'PCS')\",[shop,historicalProduct]);\n await tx.query(\"INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,5,0)\",[shop,location,historicalProduct]);";
  const lines="  const historicalBill=bill([{description:'Legacy pre-cost evidence QA',quantity:'2',unitPriceMinor:100,productId:historicalProduct}],200);\n  const historicalKey=key(),historicalSale=await post('/bills',historicalBill,historicalKey);\n  assert.equal(historicalSale.statusCode,201,historicalSale.body);\n  const historicalReplay=await post('/bills',historicalBill,historicalKey);\n  assert.ok([200,201].includes(historicalReplay.statusCode),historicalReplay.body);\n  assert.equal(historicalReplay.json().id,historicalSale.json().id);\n  const historicalProof=await scope(admin,tx=>tx.query(\"SELECT m.kind,e.cost_minor,e.unknown_reason,e.unknown_after::int AS unknown_after,v.known_asset_minor::int AS asset,v.on_hand_base::int AS on_hand,v.unknown_base::int AS unknown_base FROM stock_movements m JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id JOIN cogs_product_valuations v ON v.shop_id=m.shop_id AND v.product_id=m.product_id WHERE m.shop_id=$1 AND m.product_id=$2 AND m.invoice_line_id IN(SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$3)\",[shop,historicalProduct,historicalSale.json().id]));\n  assert.equal(historicalProof.rows.length,1,JSON.stringify(historicalProof.rows));\n  const h=historicalProof.rows[0];\n  assert.equal(h.kind,'SALE');assert.equal(h.cost_minor,null);\n  assert.equal(h.on_hand,3);assert.equal(h.unknown_base,3);assert.equal(h.unknown_after,3);assert.equal(h.asset,0);\n  assert.ok(typeof h.unknown_reason==='string'&&h.unknown_reason.length>0,JSON.stringify(h));\n  console.log('A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS');";
  const adapter=[
    ' const varAnchor='+JSON.stringify(varAnchor)+';',
    ' const authorityAnchor='+JSON.stringify(authorityAnchor)+';',
    ' const historicalAnchor='+JSON.stringify(historyAnchor)+';',
    ' const seed='+JSON.stringify(seed)+';',
    ' const historicalProbe='+JSON.stringify(lines)+';',
    " for(const a of [varAnchor,authorityAnchor,historicalAnchor])assert.equal(original.split(a).length,2,'Original source-owned fixture moved: '+a.slice(0,50));",
    " const withHistorical=original.replace(varAnchor,'const historicalProduct=randomUUID();\\n'+varAnchor)",
    "  .replace(authorityAnchor,seed+'\\n'+authorityAnchor)",
    "  .replace(historicalAnchor,historicalAnchor+'\\n'+historicalProbe);",
    " const adapted=withHistorical.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')"
  ].join('\n');
  source=source.replace(target,adapter);
  const summaryAnchor=' assert.equal(cases.length,selected.length);';
  assert.equal(source.split(summaryAnchor).length,2,'Original source-owned summary moved');
  source=source.replace(summaryAnchor,
    " assert.match(output,/A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS/);\n"+
    " console.log('A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS');\n"+
    summaryAnchor);
}


once('sealedFullReturn:true,mixedSealedLooseFullReturn:true,',
 'sealedFullReturn:false,mixedSealedLooseFullReturn:false,');
try{
 writeFileSync(file,source);
 const res=spawnSync(process.execPath,[file],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES',
  AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',
  AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES'}
 });
 const out=String(res.stdout??'')+'\n'+String(res.stderr??'');
 for(const line of out.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))console.log(line.slice(0,1900));
 assert.equal(res.status,0,'Actual paid mixed partial run failed: '+out.slice(-13500));
 assert.match(out,/A00_G16_231_AUTHENTICATED_PAID_MIXED_PARTIAL_PASS/);
 assert.match(out,/"originalAuthenticatedCases":3/);
 assert.match(out,/"fullNumberedSchema":231/);
 assert.match(out,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 if(process.env.A00_G16_231_LEGACY_STOCK_GUARD_QA==='YES')
  assert.match(out,/A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS/);
 console.log('A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS '+JSON.stringify({
  actualG16Cases:3,physicalMixedAndDamaged:true,paidManualBankRefund:true,
  originalRefundAllocations:true,originalSerialEvents:true,
  fullNumberedSchema:231,productionTouched:false,externalProviderUsed:false}));
}catch(e){console.error('A00_G16_231_PAID_PARTIAL_QA_FAIL '+String(e).slice(0,15000));process.exitCode=1}
finally{try{unlinkSync(file)}catch{}}
