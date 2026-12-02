/**
 * Run the real source-owned authenticated pharmacy location/GRN/FEFO/COGS
 * test against A00's complete proposed 231 migrations on disposable PG18.
 * The original scenario and all source assertions are kept intact.
 * No alternate unnumbered SQL and no production connection.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

const numbered232=process.env.A00_G16_232_PHARMACY_ORIGINAL_COST_QA==='YES';
assert.ok(numbered232?process.env.A00_G16_231_PHARMACY_ORIGINAL_COST_QA!=='YES':process.env.A00_G16_231_PHARMACY_ORIGINAL_COST_QA==='YES','One original pharmacy QA mode required');
const target=numbered232?232:231;
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[name],'External PostgreSQL target prohibited: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-'+target+'-pharmacy-cost-'+randomBytes(7).toString('hex')+'.mjs');
let source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(from,to){
 assert.equal(source.split(from).length,2,'Original canonical stage drift '+from.slice(0,85));
 source=source.replace(from,to);
}
once('scripts/agent6-entire-v1-migration-package.mjs',numbered232?'scripts/a00-g11-owner-232-review-package.mjs':'scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,'+(target-87)+');');
once('assert.equal(names.length,230);','assert.equal(names.length,'+target+');');
once('"ledgerEntries":230','"ledgerEntries":'+target);
once("assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,"+target+");");
const originalStart=" const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');";
const p=source.indexOf(originalStart),q=source.indexOf('\n}catch(e){',p);
assert.ok(p>0&&q>p,'Original stage/fixture boundary moved');
let adapted=String.raw`
 const original=readFileSync(join(root,'scripts/a00-g16-pharmacy-location-http-qa.ts'),'utf8');
 const ledger="assert.equal(check.rows[0].ledger,87);";
 assert.equal(original.split(ledger).length,2,'Original pharmacy source ledger assertion moved');
 const independent='if(process.env.AGENT_C_PHARMACY_DISPOSAL_QA===\'YES\'){\n      const verifier=randomUUID();';
 assert.equal(original.split(independent).length,2,'Original independent QA verifier setup changed');
 const adapted=original.replace(ledger,'assert.equal(check.rows[0].ledger,231);')
  .replace(independent,'if(true){\n      const verifier=randomUUID();');

 fixtureName='.a00-231-original-pharmacy-cost-'+token+'.ts';
 writeFileSync(join(root,'scripts',fixtureName),adapted);
 const result=spawnSync(process.execPath,['--import','tsx','scripts/'+fixtureName],{
  cwd:root,env:{...process.env,NODE_ENV:'test',G16_QA_PORT:String(dbPort),
   A00_PHARMACY_MANUFACTURER_QA:'YES',AGENT_C_PHARMACY_COST_QA:'YES'},
  encoding:'utf8',maxBuffer:18*1024*1024,timeout:110000});
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 const passes=output.split('\n').filter(x=>x.startsWith('PHARMACY_LOCATION_PASS '));
 if(result.error||result.status!==0)throw Error('Original authenticated pharmacy GRN/COGS failed: '+output.slice(-18000));
 assert.equal(passes.length,8,'Original pharmacy cost scenario count changed: '+output.slice(-10000));
 const required=[
  'three immutable GRN lot+location sources, exact local and global stock, owner API',
  'mandatory new manufacturer, exact original rational purchase basis, historical sale allocation, immutable original evidence and no cross-tenant read',
  'owner pharmacy original lot acquisition 500 vs posted shop WAC 543; same original sale once, cashier denied',
  'location FEFO ignores earlier foreign lot, split lot evidence, canonical single sale and replay',
  'owner-only read, tenant RLS, no app stock or proof writer grant'
 ];
 for(const phrase of required)assert.ok(passes.some(x=>x.includes(phrase)),'Missing original source-owned QA '+phrase);
 assert.match(output,/PHARMACY_LOCATION_SUMMARY 8\/8 PASS/);
  if(process.env.A00_PG247_PHARMACY_RETURN_REPAIR_QA==='YES'){
   assert.equal(output.split('\n').filter(line=>line.trim()==='A00_PG247_DISPOSABLE_PHARMACY_RETURN_AFTER_236_SOURCE_PATCH_APPLIED').length,1,
    'Original 232 authenticated fixture must apply exact post-236 Pharmacy successor exactly once before React checkout');
   console.log('A00_PG247_PHARMACY_SINGLE_APPLICATION_PASS');
  }
 if(process.env.A00_GRN_ORIGINAL_PO_COGS_READ_QA==='YES'){
  assert.match(output,/A00_ORIGINAL_GRN_PO_HISTORICAL_PHYSICAL_COST_PARITY_PASS/,
   'Original authenticated historical/physical COGS reader fail-closed receipt missing');
  assert.match(output,/A00_ORIGINAL_PHARMACY_SALE_COGS_MUTATED_SOURCE_UNKNOWN_PASS/,
   'Original authenticated invoice SALE must reject mutated GRN/PO cost source');
  if(process.env.A00_GRN_MARGIN_CROSS_REPORT_QA==='YES')
   assert.match(output,/A00_ORIGINAL_PHARMACY_RI06_LOT_MARGIN_CROSS_REPORT_PARITY_PASS/,
    'Original authenticated RI06 margin and Pharmacy rational lot cost must reject forged original PO source');
  if(process.env.A00_GRN_COGS_EVENT_LINEAGE_QA==='YES'){
    assert.match(output,/A00_IMPORTED_COGS_PURCHASE_EVENT_CROSS_REPORT_PARITY_PASS/);
    assert.match(output,/A00_IMPORTED_PURCHASE_COGS_COST_CLASS_SOURCE_PARITY_PASS/);
    assert.match(output,/A00_IMPORTED_PURCHASE_ASSET_DELTA_ORIGINAL_GRN_PARITY_PASS/);
    assert.match(output,/A00_IMPORTED_PURCHASE_SIDECAR_ORIGINAL_RI06_LOT_MARGIN_PARITY_PASS/);
    assert.match(output,/A00_IMPORTED_PURCHASE_COST_CLASS_ORIGINAL_RI06_PARITY_PASS/);
    console.log('A00_232_IMPORTED_PURCHASE_COGS_SIDECAR_ALL_REPORTS_PARITY_PASS');
   }
   console.log('A00_232_ORIGINAL_GRN_PO_HISTORICAL_PHYSICAL_COST_PARITY_PASS');
 }
 console.log('A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS '+JSON.stringify({
  fullNumberedSchema:231,originalAuthenticatedCases:passes.length,
  sourceOwnedOriginalLotCostMinor:500,postedWacMinor:543,
  originalGRNManufacturerImmutable:true,ownerCashierAndTenantBoundary:true,
  exactLocationFEFOAndReplay:true,
  proposedAlternativeSqlApplied:false,productionDatabaseTouched:false
 }));
`;
adapted=adapted.replaceAll('231',String(target));
source=source.slice(0,p)+adapted+source.slice(q);
try{
 writeFileSync(temp,source);
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES'}
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-25))
  console.log(line.slice(0,2500));
 assert.equal(result.status,0,'Original full '+target+' pharmacy source failed: '+output.slice(-17000));
 assert.ok(output.includes('A00_G16_'+target+'_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS'));
 assert.match(output,/"originalAuthenticatedCases":8/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 console.log('A00_G16_'+target+'_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS');
}catch(e){console.error('A00_G16_'+target+'_PHARMACY_COST_FAIL '+String(e).slice(0,19000));process.exitCode=1}
finally{try{unlinkSync(temp)}catch{}}
