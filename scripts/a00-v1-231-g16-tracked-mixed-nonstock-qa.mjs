/**
 * Verify the original Agent A authenticated tracked paid same-line mixed
 * intact/damaged packed partial return, nonstock OPEN and salvage restore on A00's complete proposed 231 PostgreSQL18 catalog.
 * Reuse source-owned original business assertions, never add an alternative
 * unnumbered writer or mutate production SQL.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.A00_G16_231_TRACKED_MIXED_NONSTOCK_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'External PostgreSQL target prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-g16-231-tracked-mixed-nonstock-'+randomBytes(7).toString('hex')+'.mjs');
const labels=[
 'new group metadata FORCE RLS, app no DML, definer restricted',
 'authentic sealed carton, four boxes, and loose GRN',
 'tracked same-line mixed whole packs and remaining reservation cancellation'
];
let original=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(from,to){
 assert.equal(original.split(from).length,2,'Original source/manifest adapted contract drift: '+from.slice(0,90));
 original=original.replace(from,to);
}
once('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);');
once('assert.equal(names.length,230);','assert.equal(names.length,231);');
once('"ledgerEntries":230','"ledgerEntries":231');
once("assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,231);");
once("original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
 "original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')");
const selector=/const selected=\[[\s\S]*?\];\ntry\{/;
assert.equal((original.match(selector)||[]).length,1,'Original full return selection changed');
original=original.replace(selector,'const selected='+JSON.stringify(labels)+';\ntry{');
once('AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
 'A00_G16_231_AUTHENTICATED_TRACKED_MIXED_NONSTOCK_PASS');
once('fullNumberedSchema:230','fullNumberedSchema:231');
once('sealedFullReturn:true,mixedSealedLooseFullReturn:true,',
 'sealedFullReturn:false,mixedSealedLooseFullReturn:false,');
if(process.env.A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_QA==='YES'){
  // Preserve original test source and all tracked return assertions. Add an
  // actual intact sale/refund before the tracked workflow, rather than
  // asserting the obsolete predecessor's unknown-cost premise on 231.
  const fixtureAnchor="const adapted=original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')";
  const saleAnchor="  const paidMixed=process.env.AGENT_A_TRACKED_MIXED_PAID_QA==='YES';";
  const probe="  const valuation=async()=>scope(app,async tx=>(await tx.query(\"SELECT on_hand_base::int AS on_hand,unknown_base::int AS unknown,known_asset_minor::int AS asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2\",[shop,product])).rows[0]);\n  const openingValue=await valuation();assert.deepEqual(openingValue,{on_hand:13,unknown:0,asset:1300});\n  const sold=await post('/bills',bill([invoiceLine([boxes[3]],boxUnit)],200));assert.equal(sold.statusCode,201,sold.body);\n  const saleInvoice=sold.json().id;\n  const saleLine=(await scope(app,tx=>tx.query(\"SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2\",[shop,saleInvoice]))).rows[0].id;\n  assert.deepEqual(await valuation(),{on_hand:11,unknown:0,asset:1100});\n  const refundKey=randomUUID(),refundPayload={confirmed:true,reason:'Verified original intact immediate refund before tracked salvage',method:'MANUAL_BANK',expectedAmountMinor:200,branchId:branch,receivedItems:[{invoiceLineId:saleLine,returnLocationId:location,inspected:true,physicalPackIds:[boxes[3]],intactSealsInspected:true}]};\n  const refunded=await post('/bills/'+saleInvoice+'/refund',refundPayload,refundKey);assert.equal(refunded.statusCode,201,refunded.body);\n  const replay=await post('/bills/'+saleInvoice+'/refund',refundPayload,refundKey);assert.ok([200,201].includes(replay.statusCode),replay.body);assert.equal(replay.json().id,refunded.json().id);\n  assert.deepEqual(await valuation(),openingValue);\n  const eventProof=await scope(app,tx=>tx.query(\"SELECT m.kind,m.delta_pieces::int AS delta,e.cost_minor::int AS cost,e.unknown_before::int AS unknown_before,e.unknown_after::int AS unknown_after,e.unknown_reason FROM stock_movements m JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id WHERE m.shop_id=$1 AND m.invoice_line_id=$2 ORDER BY m.delta_pieces\",[shop,saleLine]));\n  assert.deepEqual(eventProof.rows,[{kind:'SALE',delta:-2,cost:200,unknown_before:0,unknown_after:0,unknown_reason:null},{kind:'REFUND',delta:2,cost:200,unknown_before:0,unknown_after:0,unknown_reason:null}]);\n  console.log('A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_RETAINS_PROVENANCE_PASS');";
  once(fixtureAnchor,[
    ' const saleAnchor='+JSON.stringify(saleAnchor)+';',
    ' const successorProbe='+JSON.stringify(probe)+';',
    " assert.equal(original.split(saleAnchor).length,2,'Original tracked flow anchor changed');",
    " const adapted=original.replace(saleAnchor,successorProbe+'\\n'+saleAnchor).replace(ledger,'assert.equal(proof.rows[0].ledger,231);')"
  ].join('\n'));
}
const historicalTransition=process.env.A00_G16_231_HISTORICAL_COST_TRANSITION_QA==='YES';
if(historicalTransition){
  assert.notEqual(process.env.A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_QA,'YES','Run the positive successor and historical transition separately');
  // Full 231 catalog with the exact pinned 189 COGS routine briefly restored
  // for one real authenticated refund in the disposable fixture ONLY.
  // This is routine-transition evidence, NOT a historic installation upgrade.
  const fixtureAnchor="const adapted=original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')";
  const refundAnchor="const legacyRefund=await post('/bills/'+saleInvoice+'/refund',{confirmed:true,reason:'Original legacy immediate refund without certified carrying-cost successor',method:'MANUAL_BANK',expectedAmountMinor:200,branchId:branch,receivedItems:[{invoiceLineId:saleLine,returnLocationId:location,inspected:true,physicalPackIds:[boxes[3]],intactSealsInspected:true}]},randomUUID());";
  const prelude="      const currentRoutine=async()=>scope(admin,async tx=>(await tx.query(\"SELECT pg_get_functiondef(p.oid) AS definition,p.oid::text AS oid,p.proowner::text AS owner,p.proacl::text AS acl FROM pg_proc p WHERE p.oid='public.cogs_record_stock_movement()'::regprocedure\")).rows[0]);\n      const canonical=await currentRoutine();\n      assert.ok(canonical.definition.includes('REFUND'));\n      const oldRoutine=await (await import('node:fs/promises')).readFile(new URL('../sql/candidates/agent_c_g16_supplier_return_wac_UNNUMBERED.sql',import.meta.url),'utf8');\n      assert.equal(createHash('sha256').update(oldRoutine).digest('hex'),'543b53f296a7021f22fb98c503712c8b90a368b2b150ea0eefcc57befd84823d');\n      const beforeLegacy=await currentRoutine();\n      assert.deepEqual(beforeLegacy,canonical);\n      await scope(admin,tx=>tx.query(oldRoutine));\n      const oldInstalled=await currentRoutine();\n      assert.notEqual(oldInstalled.definition,canonical.definition);\n      assert.equal(oldInstalled.oid,canonical.oid);\n      assert.equal(oldInstalled.owner,canonical.owner);\n      assert.equal(oldInstalled.acl,canonical.acl);\n      let legacyRefund:Awaited<ReturnType<typeof post>>;\n      try{\n";
  const postlude="      }finally{\n        await scope(admin,tx=>tx.query(canonical.definition));\n        assert.deepEqual(await currentRoutine(),canonical);\n      }\n      const legacyCost=await scope(app,tx=>tx.query(\"SELECT e.cost_minor,e.unknown_before::int AS unknown_before,e.unknown_after::int AS unknown_after,e.unknown_reason FROM stock_movements m JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='REFUND'\",[shop,saleLine]));\n      assert.equal(legacyCost.rows.length,1);assert.equal(legacyCost.rows[0].cost_minor,null);assert.equal(legacyCost.rows[0].unknown_before,0);\n      assert.ok(legacyCost.rows[0].unknown_after>0);assert.ok(legacyCost.rows[0].unknown_reason);\n      console.log('A00_G16_231_EXACT_189_REFUND_UNKNOWN_COST_AND_231_ROUTINE_RESTORED_PASS');\n";
  const adaptedRefund=prelude+refundAnchor.replace('const legacyRefund=','legacyRefund=')+'\n'+postlude;
  once(fixtureAnchor,[
    ' const refundAnchor='+JSON.stringify(refundAnchor)+';',
    ' const adaptedRefund='+JSON.stringify(adaptedRefund)+';',
    " assert.equal(original.split(refundAnchor).length,2,'Original historical refund source changed');",
    " const adapted=original.replace(refundAnchor,adaptedRefund).replace(ledger,'assert.equal(proof.rows[0].ledger,231);')"
  ].join('\n'));
}
const receiptAnchor=' assert.equal(cases.length,selected.length);';
assert.equal(original.split(receiptAnchor).length,2,'Source-owned receipt assertion changed');
original=original.replace(receiptAnchor,
 (process.env.A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_QA==='YES'?
  "  assert.match(output,/A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_RETAINS_PROVENANCE_PASS/);\n"+
  "  console.log('A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_RETAINS_PROVENANCE_PASS');\n":'')+
 (historicalTransition?
  "  assert.match(output,/A00_G16_231_EXACT_189_REFUND_UNKNOWN_COST_AND_231_ROUTINE_RESTORED_PASS/);\n"+
  "  assert.match(output,/AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_PASS/);\n"+
  "  console.log('A00_G16_231_HISTORICAL_TRANSITION_ROLLBACK_PASS');\n":
  "  assert.match(output,/AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS/);\n")+
 "  assert.match(output,/AGENT_A_NONSTOCK_PACK_OPEN_PASS/);\n"+
 "  console.log('A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS');\n"+
 receiptAnchor);
try{
 writeFileSync(temp,original);
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES',
   AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES',AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',
    AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA:historicalTransition?'YES':'NO'}
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))
  console.log(line.slice(0,2200));
 assert.equal(result.status,0,'Original tracked mixed nonstock source failed: '+output.slice(-16000));
 assert.match(output,/A00_G16_231_AUTHENTICATED_TRACKED_MIXED_NONSTOCK_PASS/);
 assert.match(output,/"originalAuthenticatedCases":3/);
 assert.match(output,/A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 assert.ok(original.includes('for(const label of selected)assert.ok(cases.some(x=>x.includes(label)),label);'),
  'Original source-owned runner must verify each named case, not just summary count');
 if(historicalTransition)assert.match(output,/A00_G16_231_HISTORICAL_TRANSITION_ROLLBACK_PASS/);
 console.log((historicalTransition?'A00_G16_231_TRACKED_NONSTOCK_HISTORICAL_TRANSITION_PASS':'A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS')+' '+JSON.stringify({
  originalSourceAuthenticatedCases:3,
  genuineTrackedPackOpenIdempotency:true,
  originalTrackedPaidPartialRefundAndSalvageCOGS:!historicalTransition,
  predecessor189RoutineTransition:historicalTransition,
  originalUnknownCostSalvageRollback:historicalTransition,
  alternativeSqlApplied:false,
  fullNumberedSchema:231,
  productionDatabaseTouched:false
 }));
}catch(e){console.error('A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_FAIL '+String(e).slice(0,19000));process.exitCode=1}
finally{try{unlinkSync(temp)}catch{}}
