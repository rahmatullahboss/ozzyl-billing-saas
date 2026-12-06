/** OPS-01: source-verified SQL275 only, using canonical migration lock/receipts.
 * No login provisioning, merchant preference, flag change or app deployment.
 * Dry-run by default; apply is an explicitly authorized owner-socket operation.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file='275_inventory_owner_module_preference.sql';
const next='276_gl_cogs_reversal_journal_readback_readonly.sql';
const mode=process.argv[2]??'--dry-run';
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
check(hostname()==='pcare'&&!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'LOCAL_PCARE_HOST_REQUIRED');
check(['--dry-run','--apply','--verify'].includes(mode),'INVALID_MODE');
if(mode==='--apply')check(process.env.OZZYL_SQL275_ADMIT==='YES','SQL275_OWNER_ADMISSION_FLAG_REQUIRED');
const index=MIGRATION_FILES.indexOf(file);
check(index===260&&MIGRATION_FILES[index+1]===next,'SQL275_CANONICAL_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const prefix=MIGRATION_FILES.slice(0,index);
const prior=new Map(prefix.map(f=>[f,sha(readFileSync(root+'/sql/'+f))]));
const sql=readFileSync(root+'/sql/'+file,'utf8'),digest=sha(sql);
const pg='ozzyl-billing-postgres-1';
const app='ozzyl-billing-app-1';
const command='public.inventory_set_shop_module(uuid,uuid,text,boolean,bigint,text,text)';
const active='public.inventory_shop_module_active(uuid,text,boolean)';
const tables=['inventory_shop_module_preferences','inventory_shop_module_events','inventory_shop_module_commands'];
const quote=s=>"'"+s.replaceAll("'","''")+"'";
function docker(args,input,timeout=15000){
 const r=spawnSync('docker',args,{cwd:root,input,encoding:'utf8',timeout,maxBuffer:5*1024*1024});
 check(!r.error&&r.status===0,'DOCKER_'+args[0].toUpperCase()+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
function psql(source,timeout=15000){
 return docker(['exec','-i',pg,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing'],source,timeout);
}
function receipts(){
 const rows=new Map();
 for(const line of psql('BEGIN READ ONLY; SELECT filename,checksum FROM schema_migrations ORDER BY filename; ROLLBACK;').split('\n')){
  if(!line)continue;
  const pair=line.split('|');
  check(pair.length===2&&!rows.has(pair[0]),'SQL275_INVALID_RECEIPT');
  rows.set(pair[0],pair[1]);
 }
 return rows;
}
function verifyHistory(rows,installed=false){
 const files=installed?MIGRATION_FILES.slice(0,rows.size):prefix;
 check(installed?rows.size>=index+1&&rows.size<=MIGRATION_FILES.length:rows.size===index,
  'SQL275_LEDGER_COUNT_CONFLICT');
 for(const f of files)
  check(rows.get(f)===(prior.get(f)??sha(readFileSync(root+'/sql/'+f))),'SQL275_HISTORICAL_CHECKSUM_DRIFT');
 check(installed?rows.get(file)===digest:!rows.has(file),'SQL275_RECEIPT_STATE');
 check([...rows.keys()].every(f=>files.includes(f)),'SQL275_UNKNOWN_RECEIPT');
}
const appImage=docker(['inspect','--format','{{.Config.Image}}|{{.State.Health.Status}}',app]);
const pgHealth=docker(['inspect','--format','{{.Id}}|{{.State.Health.Status}}',pg]);
check(pgHealth.endsWith('|healthy')&&appImage.endsWith('|healthy'),'SQL275_APP_OR_DB_UNHEALTHY');
if(mode!=='--verify')check(appImage==='ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206|healthy',
 'SQL275_PRODUCTION_IMAGE_CHANGED');
verifyHistory(receipts(),mode==='--verify');
const roleSafe=`EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_commerce_capability_writer'
 AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb)
 AND NOT pg_has_role('ozzyl_app','ozzyl_commerce_capability_writer','MEMBER')
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole)
 AND to_regprocedure('public.commerce_capability_history_immutable()') IS NOT NULL`;
const absent=[...tables.map(t=>`to_regclass('public.${t}') IS NULL`),
 `to_regprocedure('${command}') IS NULL`,`to_regprocedure('${active}') IS NULL`].join(' AND ');
const privilegeChecks=[
 ...tables.map(t=>`EXISTS(SELECT 1 FROM pg_class WHERE oid='public.${t}'::regclass AND relrowsecurity AND relforcerowsecurity)`),
 ...tables.flatMap(t=>['INSERT','UPDATE','DELETE','TRUNCATE'].flatMap(p=>['ozzyl_app','ozzyl_commerce_capability_writer'].map(r=>
  `NOT has_table_privilege('${r}','public.${t}','${p}')`))),
 `has_table_privilege('ozzyl_app','public.inventory_shop_module_preferences','SELECT')`,
 `has_table_privilege('ozzyl_app','public.inventory_shop_module_events','SELECT')`,
 `NOT has_table_privilege('ozzyl_app','public.inventory_shop_module_commands','SELECT')`,
 `NOT has_table_privilege('ozzyl_commerce_capability_writer','public.memberships','SELECT')`,
 `NOT has_function_privilege('ozzyl_app','${command}','EXECUTE')`,
 `has_function_privilege('ozzyl_commerce_capability_writer','${command}','EXECUTE')`,
 `has_function_privilege('ozzyl_app','${active}','EXECUTE')`,
 `NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.oid IN ('${command}'::regprocedure,'${active}'::regprocedure) AND a.grantee=0 AND a.privilege_type='EXECUTE')`,
 `NOT EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
 WHERE c.oid IN (${tables.map(t=>"'public."+t+"'::regclass").join(',')}) AND a.grantee=0)`,
 `(SELECT count(*)=2 FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND
 (tgrelid,tgname) IN (('public.inventory_shop_module_events'::regclass,'inventory_shop_module_events_immutable'),
 ('public.inventory_shop_module_commands'::regclass,'inventory_shop_module_commands_immutable')))`
].map(x=>'('+x+')').join(' AND ');
const readBool=expr=>psql('BEGIN READ ONLY; SELECT ('+expr+'); ROLLBACK;')==='t';
check(readBool(roleSafe),'SQL275_RESTRICTED_ROLE_UNSAFE');
if(mode!=='--verify'){
 check(readBool(absent),'SQL275_SCHEMA_ALREADY_OR_PARTIALLY_PRESENT');
 const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
  {cwd:root,encoding:'utf8',timeout:13000,maxBuffer:1024*1024});
 check(backup.status===0,'SQL275_PAIRED_RECOVERY_MARKER_MISSING');
 const response=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(3500)});
 check(response.status===200&&(await response.json()).ok===true,'SQL275_APP_READY_FAILED');
}
if(mode==='--dry-run'){
 console.log(JSON.stringify({status:'SQL275_ADMISSION_DRY_RUN_PASS',checksum:digest,priorReceipts:index,targetReceipts:index+1,
  priorHistoryVerified:true,roleSafe:true,backupVerified:true,appAndPgHealthy:true,productionChanged:false}));
}else if(mode==='--verify'){
 check(readBool(privilegeChecks),'SQL275_PRIVILEGE_OR_RLS_DRIFT');
 console.log(JSON.stringify({status:'SQL275_ADMISSION_VERIFY_PASS',checksum:digest,receipts:receipts().size,forceRls:true,appDirectWriteDenied:true,restrictedCommandOnly:true,productionChanged:false}));
}else{
 const expected=quote(JSON.stringify(Object.fromEntries(prior)));
 const empty=tables.map(t=>`NOT EXISTS(SELECT 1 FROM public.${t})`).join(' AND ');
 const statement=['BEGIN;', "SET LOCAL lock_timeout='4000ms';", "SET LOCAL statement_timeout='20000ms';",
  'SELECT pg_advisory_xact_lock(2026,1106);',
  'DO $guard$ BEGIN IF (SELECT count(*) FROM schema_migrations)<>260 OR',
  ' (SELECT jsonb_object_agg(filename,checksum) FROM schema_migrations) IS DISTINCT FROM '+expected+'::jsonb OR',
  ' NOT ('+roleSafe+') OR NOT ('+absent+') THEN RAISE EXCEPTION \'SQL275_ADMISSION_CONFLICT\'; END IF; END $guard$;',
  sql,
  'INSERT INTO schema_migrations(filename,checksum) VALUES('+quote(file)+','+quote(digest)+');',
  'DO $post$ BEGIN IF (SELECT count(*) FROM schema_migrations)<>261 OR NOT ('+privilegeChecks+') OR NOT ('+empty+')',
  " THEN RAISE EXCEPTION 'SQL275_TRANSACTION_POSTFLIGHT_FAILED'; END IF; END $post$;",'COMMIT;'].join('\n');
 try{psql(statement,70000);}catch(e){
  console.error(JSON.stringify({status:'SQL275_APPLY_OUTCOME_UNCERTAIN_READBACK_REQUIRED',reason:String(e?.message??e).slice(0,100)}));
  const rows=receipts();console.error(JSON.stringify({receipts:rows.size,receiptMatches:rows.get(file)===digest}));
  process.exit(1);
 }
 const rows=receipts();verifyHistory(rows,true);
 check(readBool(privilegeChecks),'SQL275_POSTFLIGHT_SECURITY_FAILED');
 check(docker(['inspect','--format','{{.Id}}|{{.State.Health.Status}}',pg])===pgHealth,'SQL275_PG_CONTAINER_CHANGED');
 console.log(JSON.stringify({status:'SQL275_ADMISSION_PASS',checksum:digest,receipts:rows.size,forceRls:true,appDirectWriteDenied:true,
  restrictedCommandOnly:true,preferencesInitiallyEmpty:true,postgresUnchanged:true,shopActivation:false,writerProvisioned:false}));
}
