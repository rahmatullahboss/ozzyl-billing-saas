/**
 * Verify proposed 231 final step atomicity, replay and RLS/ACL boundaries.
 * Uses untouched Agent6 canonical disposable PostgreSQL18 migration suite
 * with a temporary 231-count adapter; never modifies historical SQL or DB.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.A00_G11_G16_231_SCHEMA_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'Existing DB target denied '+key);
const source=readFileSync(join(root,'scripts/agent6-v1-230-pg18-qa.mjs'),'utf8');
const tag=randomBytes(7).toString('hex'),temp=join(root,'scripts','.a00-231-schema-'+tag+'.mjs');
function once(text,from,to){
 assert.equal(text.split(from).length,2,'Original QA source moved: '+from);
 return text.replace(from,to);
}
let qa=source;
for(const [from,to] of [
 ['scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs'],
 ['assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);'],
 ['assert.equal(names.length,230);','assert.equal(names.length,231);'],
 ['setManifest(names.slice(0,229));','setManifest(names.slice(0,230));'],
 ['assert.equal(prefix.ledgerEntries,229);','assert.equal(prefix.ledgerEntries,230);'],
 ["assert.equal((await query('SELECT count(*)::int n FROM schema_migrations'))[0].n,229,",
  "assert.equal((await query('SELECT count(*)::int n FROM schema_migrations'))[0].n,230,"],
 ['assert.equal(finish.ledgerEntries,230);','assert.equal(finish.ledgerEntries,231);'],
 ['assert.equal(replay.skipped,230);','assert.equal(replay.skipped,231);'],
 ["assert.equal((await query('SELECT COUNT(*)::int n FROM schema_migrations','v1restore'))[0].n,230);",
  "assert.equal((await query('SELECT COUNT(*)::int n FROM schema_migrations','v1restore'))[0].n,231);"],
 ['failedStep:244,rolledBackTo:229','failedStep:245,rolledBackTo:230'],
 ['restoredLedger:230','restoredLedger:231'],
 ["'AGENT6_V1_CANONICAL_230_PG18_PASS '","'A00_G11_G16_231_CANONICAL_PG18_PASS '"]
]) qa=once(qa,from,to);
const accessCheck=[
 '  const authorized=await query("SELECT has_column_privilege(\'ozzyl_g16_bill_poster\',\'public.g11_points_events\',\'shop_id\',\'SELECT\') AS link_read,"+',
 '    "has_column_privilege(\'ozzyl_g16_bill_poster\',\'public.g11_points_events\',\'points_delta\',\'SELECT\') AS amount_read,"+',
 '    "has_table_privilege(\'ozzyl_g16_bill_poster\',\'public.g11_points_events\',\'INSERT\') AS can_insert,"+',
 '    "has_table_privilege(\'ozzyl_g16_bill_poster\',\'public.g11_points_events\',\'UPDATE\') AS can_update,"+',
 '    "has_table_privilege(\'ozzyl_g16_bill_poster\',\'public.g11_points_events\',\'DELETE\') AS can_delete,"+',
 '    "pg_has_role(\'ozzyl_app\',\'ozzyl_g16_bill_poster\',\'USAGE\') AS app_inherits");',
 '  assert.deepEqual(authorized,[{link_read:true,amount_read:false,can_insert:false,',
 '    can_update:false,can_delete:false,app_inherits:false}]);',
 '  const rls=await query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=\'public.g11_points_events\'::regclass");',
 '  assert.deepEqual(rls,[{relrowsecurity:true,relforcerowsecurity:true}]);',
 "  console.log('A00_231_G11_G16_COLUMN_ONLY_NOESCALATION_AND_FORCE_RLS_PASS');",
 "  const secured=await query(\"SELECT tgname,tgenabled,tgdeferrable,tginitdeferred,tgrelid::regclass::text AS relation,tgfoid::regprocedure::text AS routine FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('g16_serial_combined_partial_line_complete','g16_partial_mixed_return_complete','serial_partial_return_evidence_guard')\");",
 "  for(const [name,relation,routine,deferred] of [['g16_serial_combined_partial_line_complete','invoice_order_partial_return_lines','g16_serial_combined_partial_line_complete',true],['g16_partial_mixed_return_complete','invoice_order_partial_return_lines','g16_partial_mixed_return_complete',true],['serial_partial_return_evidence_guard','electronics_serial_partial_return_units','g16_serial_partial_return_evidence_guard',false]]){",
 "    const matched=secured.filter(t=>t.tgname===name);",
 "    assert.equal(matched.length,1,'Unexpected missing/duplicate original serial constraint '+name);",
 "    const t=matched[0];",
 "    assert.ok(['O','A'].includes(t.tgenabled),'Serial constraint disabled/replica-only: '+name);",
 "    assert.equal(t.relation,relation,'Serial constraint attached to wrong original table: '+name);",
 "    assert.ok(t.routine.includes(routine),'Serial constraint wrong execution routine: '+name);",
 "    if(deferred)assert.ok(t.tgdeferrable&&t.tginitdeferred,'Serial exact-count constraint is not deferred: '+name);",
 "  }",
 "  console.log('A00_231_G16_ORIGINAL_SERIAL_CONSTRAINTS_ENABLED_AND_ROUTINE_BOUND_PASS');",
 "  const appClient=new pg.Client({connectionString:url('v1qa').replace('postgresql://postgres@','postgresql://ozzyl_app@'),connectionTimeoutMillis:5000});",
 "  await appClient.connect();",
 "  try{",
 "    for(const [tableName,triggerName] of [['invoice_order_partial_return_lines','g16_serial_combined_partial_line_complete'],['invoice_order_partial_return_lines','g16_partial_mixed_return_complete'],['electronics_serial_partial_return_units','serial_partial_return_evidence_guard']]){",
 "      await assert.rejects(appClient.query('ALTER TABLE public.'+tableName+' DISABLE TRIGGER '+triggerName),(e)=>e.code==='42501');",
 "    }",
 "  }finally{await appClient.end();}",
 "  const retained=await query(\"SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A') AND tgname IN ('g16_serial_combined_partial_line_complete','g16_partial_mixed_return_complete','serial_partial_return_evidence_guard')\");",
 "  assert.deepEqual(retained,[{n:3}]);",
 "  console.log('A00_231_G16_GENERIC_APP_CANNOT_DISABLE_SERIAL_GUARDS_PASS');",
 ...((process.env.A00_FINANCE_236_SOURCE_CHAIN_QA==='YES')?[
  "  const fsql=(await query(\"SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) AS body\"))[0].body;",
  "  assert.match(fsql,/method IN\\('CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT'\\)/);",
  "  assert.match(fsql,/f.method IN\\('CASH','MANUAL_BANK','MANUAL_MOBILE'\\)/);",
  "  assert.match(fsql,/f.method='EXCHANGE_CREDIT' AND r.warranty_exchange_claim_id IS NOT NULL/);",
  "  const deferred=(await query(\"SELECT tgname,tgenabled,tgdeferrable,tginitdeferred,tgrelid::regclass::text AS relation FROM pg_trigger WHERE tgfoid='public.g16_tracked_refund_allocation_complete_guard()'::regprocedure AND NOT tgisinternal\"));",
  "  assert.ok(deferred.some(t=>t.relation==='refund_records'&&t.tgdeferrable&&t.tginitdeferred&&['O','A'].includes(t.tgenabled)),'Refund commit guard missing or disabled');",
  "  const gsql=(await query(\"SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body\"))[0].body;",
  "  for(const token of ['G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED','G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED','G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED','G16_WARRANTY_REFUND_CONSERVATION_MISMATCH'])assert.ok(gsql.includes(token),'Missing commit fence '+token);",
  "  assert.match(gsql,/v_row.claim_status\s*<>\s*'RESOLVED'/);",
  "  assert.ok(gsql.includes(\"NEW.method IN('MANUAL_BANK','MANUAL_MOBILE')\"));",
  "  assert.ok(gsql.includes('pg_current_xact_id()'));",
  "  console.log('A00_FINANCE_236_EFFECTIVE_SELECTOR_AND_DEFERRED_WARRANTY_G10_FENCE_PASS '+JSON.stringify({activeDeferred:deferred.filter(t=>t.relation==='refund_records').length,claimBoundManualCashSelectorPermissive:true,cashOnlyWithoutG10MustFailAtCommit:true,realForbiddenPostingNotDirectlyExercised:true}));"
 ]:[]),
 '  const replay=migrate();'
].join('\n');
qa=once(qa,' const replay=migrate();',accessCheck);
if(process.env.A00_G16_231_EFFECTIVE_AUDIT_QA==='YES'){
 const anchor="  console.log('AGENT6_CUSTODY_230_EFFECTIVE_SCHEMA_AUDIT_PASS '";
 const injected="   console.log('A00_G16_231_EFFECTIVE_SCHEMA_CATALOG_JSON '+JSON.stringify({...effectiveAudit,schema:'FULL_NUMBERED_231_DISPOSABLE_PG18',migrationLedger:231,alternatives:effectiveAudit.alternatives.map(({absentIn230,...item})=>({...item,absentIn231:absentIn230}))}));\n";
 qa=once(qa,anchor,injected+anchor);
}
try{
 writeFileSync(temp,qa);
 const r=spawnSync(process.execPath,['scripts/'+temp.split('/').at(-1)],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:15*1024*1024,
  env:{...process.env,NODE_ENV:'test',AGENT6_V1_DISPOSABLE_PG18:'YES'}});
 const output=String(r.stdout||'')+'\n'+String(r.stderr||'');
 for(const line of output.split('\n').filter(x=>/A00_|AGENT6_V1_DISPOSABLE_CLEANUP|Error|FAIL/.test(x)).slice(-25))
  console.log(line.startsWith('A00_G16_231_EFFECTIVE_SCHEMA_CATALOG_JSON ')?line:line.slice(0,1600));
 assert.equal(r.status,0,'231 last step schema test failed '+output.slice(-13000));
 assert.match(output,/A00_231_G11_G16_COLUMN_ONLY_NOESCALATION_AND_FORCE_RLS_PASS/);
 assert.match(output,/A00_G11_G16_231_CANONICAL_PG18_PASS/);
 assert.match(output,/"failedStep":245/);
 assert.match(output,/"restoredLedger":231/);
 assert.match(output,/AGENT6_V1_DISPOSABLE_CLEANUP PASS/);
 console.log('A00_231_G11_G16_MIGRATION_SECURITY_QA_PASS');
}catch(error){process.exitCode=1;console.error('A00_231_SECURITY_QA_FAIL '+String(error).slice(0,14500))}
finally{try{unlinkSync(temp)}catch{}}
