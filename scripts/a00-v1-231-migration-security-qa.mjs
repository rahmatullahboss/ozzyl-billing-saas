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
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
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
if(process.env.A00_231_MARKETING_SCHEMA_QA==='YES'){
 const marketingChecks=[
  " const marketingTables=['g11_campaigns','g11_campaign_jobs','g11_campaign_delivery_events','g11_campaign_suppressions','g11_campaign_webhook_receipts','g11_marketing_provider_accounts','g11_marketing_verified_channel_events','g11_shop_dispatch_policy'];",
  " const marketingRls=await query(\"SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN (\"+marketingTables.map(n=>\"'\"+n+\"'\").join(',')+\")\");",
  " assert.equal(marketingRls.length,marketingTables.length);",
  " assert.ok(marketingRls.every(t=>t.relrowsecurity&&t.relforcerowsecurity));",
  " const roles=await query(\"SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,pg_has_role('ozzyl_app',rolname,'MEMBER') AS app_member FROM pg_roles WHERE rolname IN ('ozzyl_marketing_writer','ozzyl_pos_sms_admin','ozzyl_pos_sms_dispatcher')\");",
  " assert.equal(roles.length,3);",
  " assert.ok(roles.every(r=>!r.rolcanlogin&&!r.rolsuper&&!r.rolbypassrls&&!r.rolcreaterole&&!r.rolcreatedb&&!r.rolreplication&&!r.app_member));",
  " for(const table of marketingTables){",
  "  const acl=(await query(\"SELECT has_any_column_privilege('ozzyl_app','public.\"+table+\"','INSERT') AS i,has_any_column_privilege('ozzyl_app','public.\"+table+\"','UPDATE') AS u,has_table_privilege('ozzyl_app','public.\"+table+\"','DELETE') AS d\"))[0];",
  "  assert.deepEqual(acl,{i:false,u:false,d:false},table+' generic app write access');",
  " }",
  " const providerAcl=(await query(\"SELECT has_any_column_privilege('ozzyl_marketing_writer','g11_marketing_provider_accounts','INSERT') AS i,has_any_column_privilege('ozzyl_marketing_writer','g11_marketing_provider_accounts','UPDATE') AS u,has_table_privilege('ozzyl_marketing_writer','g11_marketing_provider_accounts','DELETE') AS d\"))[0];",
  " assert.deepEqual(providerAcl,{i:false,u:false,d:false});",
  " const smsAcl=(await query(\"SELECT has_table_privilege('ozzyl_pos_sms_admin','memberships','SELECT') AS membership_read,has_table_privilege('ozzyl_pos_sms_dispatcher','shops','SELECT') AS shop_read,has_column_privilege('ozzyl_pos_sms_admin','pos_sms_settings','enabled','UPDATE') AS admin_enable,has_column_privilege('ozzyl_pos_sms_dispatcher','pos_sms_settings','enabled','UPDATE') AS dispatcher_enable\"))[0];",
  " assert.deepEqual(smsAcl,{membership_read:false,shop_read:false,admin_enable:false,dispatcher_enable:false});",
  " const dispatcherTables=['pos_sms_settings','pos_sms_suppressions','pos_sms_outbox','pos_sms_delivery_receipts','pos_sms_attempts','customers','invoices','invoice_payments','invoice_order_returns','invoice_order_partial_returns','refund_records','showroom_emi_plans','showroom_emi_revisions','showroom_emi_installments','customer_invoice_shares'];",
  " const dispatcherRls=await query(\"SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN (\"+dispatcherTables.map(x=>\"'\"+x+\"'\").join(',')+\")\");",
  " assert.equal(dispatcherRls.length,dispatcherTables.length,'SMS dispatcher referenced relation absent');",
  " assert.ok(dispatcherRls.every(x=>x.relrowsecurity&&x.relforcerowsecurity),'SMS dispatcher accessible table must enforce RLS');",
  " for(const name of dispatcherTables){",
  "  const grant=(await query(\"SELECT has_table_privilege('ozzyl_pos_sms_dispatcher','public.\"+name+\"','SELECT') AS allowed\"))[0];",
  "  assert.equal(grant.allowed,true,name+' dispatcher SELECT grant missing');",
  " }",
  " console.log('A00_231_SMS_DISPATCHER_ALL_15_GRANTED_TABLES_FORCE_RLS_PASS');",
  " const defaults=await query(\"SELECT table_name,column_name,column_default FROM information_schema.columns WHERE table_schema='public' AND (table_name,column_name) IN (('g11_campaigns','state'),('g11_campaigns','kill_switch'),('g11_marketing_provider_accounts','active'),('g11_shop_dispatch_policy','enabled'),('pos_sms_settings','enabled'))\");",
  " assert.equal(defaults.length,5);",
  " for(const [table,col,wanted] of [['g11_campaigns','state',\"'DRAFT'::text\"],['g11_campaigns','kill_switch','true'],['g11_marketing_provider_accounts','active','false'],['g11_shop_dispatch_policy','enabled','false'],['pos_sms_settings','enabled','false']])assert.equal(defaults.find(x=>x.table_name===table&&x.column_name===col)?.column_default,wanted);",
  " const empty=(await query(\"SELECT (SELECT count(*)::int FROM g11_marketing_provider_accounts) AS accounts,(SELECT count(*)::int FROM g11_campaign_jobs) AS jobs,(SELECT count(*)::int FROM pos_sms_outbox) AS sms_jobs\"))[0];",
  " assert.deepEqual(empty,{accounts:0,jobs:0,sms_jobs:0});",
  " console.log('A00_231_MARKETING_SMS_DEFAULT_OFF_ACL_RLS_PASS '+JSON.stringify({marketingTables:marketingTables.length,roles:roles.length,defaultOffColumns:defaults.length,providerCalls:0}));",
  " const marketingSource=readFileSync(join(root,'scripts/agent09m-pg-acceptance.mjs'),'utf8');",
  " const start=marketingSource.indexOf(\"  if(process.env.G11M_CANDIDATE_ONLY!=='YES'){\");",
  " const end=marketingSource.indexOf('  const rel=await owner.query(');",
  " assert.ok(start>0&&end>start,'Original campaign acceptance source moved');",
  " let marketingQa=marketingSource.slice(0,start)+'  // Numbered schema already applied by canonical migrator.\\n'+marketingSource.slice(end);",
  " marketingQa=marketingQa.replace(\"expectedPort=55679,db='ozzyl_billing'\",\"expectedPort=Number(process.env.A00_231_MARKETING_QA_PORT),db='v1qa'\");",
  " marketingQa=marketingQa.replaceAll(\"user:'ozzyl_owner'\",\"user:'postgres'\");",
  " assert.ok(marketingQa.includes('expectedPort=Number(process.env.A00_231_MARKETING_QA_PORT)')&&!marketingQa.includes('owner.query(candidate)'));",
  " const childFile=join(root,'scripts','.a00-marketing-231-'+randomBytes(6).toString('hex')+'.mjs');",
  " try{",
  "  writeFileSync(childFile,marketingQa);",
  "  const campaign=run(process.execPath,['--import','tsx',childFile],{cwd:root,env:{...process.env,NODE_ENV:'test',G11M_DISPOSABLE_PG18:'YES',A00_231_MARKETING_QA_PORT:String(port)}});",
  "  assert.match(campaign,/G11M PG18 two-shop RLS, Owner authorization, draft-only & non-privileged deny PASS/);",
  "  assert.match(campaign,/G11M acceptance PASS/);",
  "  console.log('A00_231_ORIGINAL_MARKETING_TWO_SHOP_ACCEPTANCE_PASS');",
  " }finally{rmSync(childFile,{force:true});}",
  " const replay=migrate();"
 ].join('\n');
 qa=once(qa,'  const replay=migrate();',marketingChecks);
}
if(process.env.A00_231_G11_OWNER_ACL_QA==='YES'){
 assert.equal(process.env.A00_231_MARKETING_SCHEMA_QA,'YES',
  'Run real two-shop marketing acceptance after corrective ACL');
 const anchor=" const marketingSource=readFileSync(join(root,'scripts/agent09m-pg-acceptance.mjs'),'utf8');";
 const checks=[
  " const before=(await query(\"SELECT has_table_privilege('ozzyl_marketing_writer','public.memberships','SELECT') AS members,has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS shops\"))[0];",
  " assert.deepEqual(before,{members:true,shops:true},'Must reproduce pre-fix global control-plane read');",
  " const corrective=readFileSync(join(root,'sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql'),'utf8');",
  " await query(corrective);",
  " const after=(await query(\"SELECT has_table_privilege('ozzyl_marketing_writer','public.memberships','SELECT') AS members,has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS shops,has_table_privilege('ozzyl_marketing_writer','public.pos_sms_owner_membership','SELECT') AS scoped\"))[0];",
  " assert.deepEqual(after,{members:false,shops:false,scoped:true});",
  " const ownerFunction=(await query(\"SELECT pg_get_functiondef('public.g11_campaign_insert_owner()'::regprocedure) AS body\"))[0].body;",
  " assert.match(ownerFunction,/FROM public\\.pos_sms_owner_membership/);",
  " assert.doesNotMatch(ownerFunction,/FROM memberships\\b/);",
  " const check=new pg.Client({connectionString:url('v1qa'),connectionTimeoutMillis:5000});",
  " await check.connect();",
  " try{",
  "  await check.query('BEGIN');",
  "  await check.query('SET LOCAL ROLE ozzyl_marketing_writer');",
  "  await check.query(\"SELECT set_config('app.shop_id','00000000-0000-0000-0000-000000000000',true)\");",
  "  const noOwner=await check.query('SELECT shop_id FROM pos_sms_owner_membership');",
  "  assert.equal(noOwner.rowCount,0);",
  "  await assert.rejects(check.query('SELECT shop_id FROM public.memberships'),e=>e.code==='42501');",
  " }finally{await check.query('ROLLBACK').catch(()=>undefined);await check.end();}",
  " console.log('A00_231_G11_MARKETING_NO_GLOBAL_OWNER_READ_PASS');",
  anchor
 ].join('\n');
 qa=once(qa,anchor,checks);
 qa=once(qa," console.log('A00_231_ORIGINAL_MARKETING_TWO_SHOP_ACCEPTANCE_PASS');"," console.log('A00_231_ORIGINAL_MARKETING_TWO_SHOP_ACCEPTANCE_PASS');\n const runtimeSource=readFileSync(join(root,'scripts/agent09m-pg-runtime-acceptance.mjs'),'utf8');\n let runtimeQa=runtimeSource.replace(\n   \"const host='127.0.0.1',port=55679,database='ozzyl_billing';\",\n   \"const host='127.0.0.1',port=Number(process.env.A00_231_MARKETING_QA_PORT),database='v1qa';\");\n for(const [role,url] of [['ozzyl_app','DATABASE_URL'],['ozzyl_owner','DATABASE_OWNER_URL'],['g11m_executor','G11_MARKETING_WRITER_DATABASE_URL']]){\n  runtimeQa=runtimeQa.replace(\"'postgres://\"+role+\"@127.0.0.1:55679/ozzyl_billing'\",\"\\x60postgres://\"+(role==='ozzyl_owner'?'postgres':role)+\"@127.0.0.1:\\x24{port}/v1qa\\x60\");\n }\n runtimeQa=runtimeQa.replace(\"user:'ozzyl_owner'\",\"user:'postgres'\");\n assert.ok(runtimeQa.includes('port=Number(process.env.A00_231_MARKETING_QA_PORT)')&&!runtimeQa.includes('55679/ozzyl_billing'));\n const runFile=join(root,'scripts','.a00-g11-owner-runtime-'+randomBytes(6).toString('hex')+'.mjs');\n try{\n  writeFileSync(runFile,runtimeQa);\n  const output=run(process.execPath,['--import','tsx',runFile],{cwd:root,env:{...process.env,NODE_ENV:'test',G11M_DISPOSABLE_PG18:'YES',A00_231_MARKETING_QA_PORT:String(port)}});\n  assert.match(output,/G11M PG18 runtime PASS: real owner draft save\\/read/);\n  console.log('A00_231_G11_REAL_APP_OWNER_VIEW_AND_TENANT_PASS');\n }finally{rmSync(runFile,{force:true});}");
 qa=once(qa,"  console.log('A00_231_G11_REAL_APP_OWNER_VIEW_AND_TENANT_PASS');","  console.log('A00_231_G11_REAL_APP_OWNER_VIEW_AND_TENANT_PASS');\n  const m4Source=readFileSync(join(root,'scripts/agent09m-pg-m4-runtime.mjs'),'utf8');\n  let m4Qa=m4Source.replaceAll(\"port:55679\",\"port:Number(process.env.A00_231_MARKETING_QA_PORT)\");\n  m4Qa=m4Qa.replaceAll(\"database:'ozzyl_billing'\",\"database:'v1qa'\");\n  m4Qa=m4Qa.replaceAll(\"user:'ozzyl_owner'\",\"user:'postgres'\");\n  for(const role of ['ozzyl_app','ozzyl_owner','g11m_executor']){\n    m4Qa=m4Qa.replace(\"'postgres://\"+role+\"@127.0.0.1:55679/ozzyl_billing'\",\n      \"\\x60postgres://\"+(role==='ozzyl_owner'?'postgres':role)+\"@127.0.0.1:\\x24{process.env.A00_231_MARKETING_QA_PORT}/v1qa\\x60\");\n  }\n  assert.ok(!m4Qa.includes('55679/ozzyl_billing')&&!m4Qa.includes(\"port:55679\"));\n  const m4File=join(root,'scripts','.a00-g11-owner-m4-'+randomBytes(6).toString('hex')+'.mjs');\n  try{\n   writeFileSync(m4File,m4Qa);\n   const out=run(process.execPath,['--import','tsx',m4File],{cwd:root,\n     env:{...process.env,NODE_ENV:'test',G11M_DISPOSABLE_PG18:'YES',A00_231_MARKETING_QA_PORT:String(port)},timeout:108000});\n   assert.match(out,/G11M4 real PG18 PASS:/);\n   console.log('A00_231_G11_M4_VERIFIED_CONSENT_QUEUE_AND_ROLE_PASS');\n  }finally{rmSync(m4File,{force:true});}");
}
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
