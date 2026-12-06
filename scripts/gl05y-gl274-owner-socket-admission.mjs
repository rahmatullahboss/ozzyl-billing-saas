/** GL05Y SQL274: forward-only owner-socket migration admission.
 * No merchant posting on migration; normal app and PUBLIC cannot call writer.
 * Dry-run by default; --apply requires explicit operator authorization.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file='274_gl_full_immediate_cogs_reversal_restricted.sql';
const mode=process.argv[2]??'--dry-run';
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
check(hostname()==='pcare'&&!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,
 'LOCAL_PRODUCTION_HOST_ONLY');
check(['--dry-run','--apply','--verify'].includes(mode),'INVALID_MODE');
if(mode==='--apply')check(process.env.OZZYL_GL274_ADMIT==='YES','OWNER_ADMISSION_FLAG_REQUIRED');
check(MIGRATION_FILES.length===260&&MIGRATION_FILES.at(-1)===file,
 'GL274_MIGRATION_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const expected=new Map(MIGRATION_FILES.slice(0,-1).map(f=>[f,sha(readFileSync(root+'/sql/'+f))]));
const source=readFileSync(root+'/sql/'+file,'utf8'),checksum=sha(source);
const pg='ozzyl-billing-postgres-1';
function docker(args,input,timeout=18000){
 const r=spawnSync('docker',args,{cwd:root,input,encoding:'utf8',timeout,maxBuffer:5*1024*1024});
 check(!r.error&&r.status===0,'DOCKER_'+args[0].toUpperCase()+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
function psql(sql,timeout=18000){
 return docker(['exec','-i',pg,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','ozzyl_owner','-d','ozzyl_billing'],sql,timeout);
}
function ledger(){
 const rows=new Map();
 for(const line of psql('SELECT filename,checksum FROM schema_migrations ORDER BY filename;').split('\n')){
  if(!line)continue;
  const values=line.split('|');
  check(values.length===2&&!rows.has(values[0]),'GL274_INVALID_RECEIPT');
  rows.set(values[0],values[1]);
 }
 return rows;
}
function verify(rows,installed){
 check(rows.size===(installed?260:259),'GL274_LEDGER_COUNT_MISMATCH');
 for(const [name,value] of expected)
  check(rows.get(name)===value,'GL274_HISTORICAL_SHA_DRIFT');
 check(installed?rows.get(file)===checksum:!rows.has(file),'GL274_NEW_RECEIPT_STATE');
 check([...rows.keys()].every(k=>expected.has(k)||(installed&&k===file)),'GL274_UNKNOWN_RECEIPT');
}
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const database=JSON.parse(docker(['inspect',pg]))[0];
const preImage='ozzyl-billing:ops07-g07g08-pilot-b0d1efce-20261206';
const afterImage='ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206';
check([preImage,afterImage].includes(app.Config.Image)&&app.State.Health?.Status==='healthy',
 'GL274_APP_IMAGE_OR_HEALTH_CHANGED');
check(database.State.Health?.Status==='healthy','GL274_POSTGRES_NOT_HEALTHY');
verify(ledger(),mode==='--verify');
const func="public.g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)";
const dep=psql([
 "SELECT",
 " (to_regprocedure('public.g17_post_verified_cogs_engine(uuid,uuid)') IS NOT NULL),",
 " (to_regprocedure('public.g17_post_full_immediate_refund_engine(uuid,uuid)') IS NOT NULL),",
 " (to_regprocedure('"+func+"') IS NOT NULL);"
].join('\n'));
check(dep===(mode==='--verify'?'t|t|t':'t|t|f'),'GL274_DEPENDENCY_CONFLICT');
check(psql("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app';")==='f|f',
 'GL274_APP_HAS_PRIVILEGED_ROLE');
const countSql=[
 "SELECT (SELECT count(*) FROM gl_journal_entries),",
 " (SELECT count(*) FROM gl_journal_source_audit),",
 " (SELECT count(*) FROM invoices),",
 " (SELECT count(*) FROM stock_movements),",
 " (SELECT count(*) FROM refund_records);"
].join('\n');
const initial=psql(countSql);
const backup=spawnSync(process.execPath,
 ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:13000,maxBuffer:1024*1024});
check(backup.status===0,'GL274_PAIRED_RECOVERY_MARKER_MISSING');
const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
try{
 const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:controller.signal});
 check(r.status===200&&(await r.json()).ok===true,'GL274_APP_NOT_READY');
}finally{clearTimeout(timer);}
function permissions(){
 return psql([
 "SELECT",
 " (to_regprocedure('"+func+"') IS NOT NULL),",
 " (NOT has_function_privilege('ozzyl_app','"+func+"','EXECUTE')),",
 " (NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL",
 "  aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a",
 "  WHERE p.oid='"+func+"'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE')),",
 " (NOT has_function_privilege('ozzyl_app','public.g17_post_verified_cogs_engine(uuid,uuid)','EXECUTE')),",
 " (NOT has_function_privilege('ozzyl_app','public.g17_post_full_immediate_refund_engine(uuid,uuid)','EXECUTE')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_source_audit','INSERT')),",
 " (SELECT relrowsecurity AND relforcerowsecurity",
 "  FROM pg_class WHERE oid='public.gl_journal_entries'::regclass),",
 " (SELECT relrowsecurity AND relforcerowsecurity",
 "  FROM pg_class WHERE oid='public.gl_journal_source_audit'::regclass);"
 ].join('\n'));
}
if(mode==='--dry-run'){
 console.log(JSON.stringify({status:'GL274_OWNER_ADMISSION_DRY_RUN_PASS',
  checksum,oldReceipts:259,newReceipts:260,backupVerified:true,
  appHealthy:true,dbHealthy:true,financialMutation:false,productionChanged:false}));
}else if(mode==='--verify'){
 check(permissions()==='t|t|t|t|t|t|t|t|t','GL274_PRIVILEGES_OR_RLS_CHANGED');
 console.log(JSON.stringify({status:'GL274_OWNER_ADMISSION_VERIFY_PASS',
  checksum,receipts:260,restrictedWriterExists:true,appExecutionDenied:true,
  publicExecutionDenied:true,financialMutation:false}));
}else{
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const history=JSON.stringify(Object.fromEntries(expected));
 const command=[
 'BEGIN;',
 "SET LOCAL lock_timeout='4000ms';",
 "SET LOCAL statement_timeout='20000ms';",
 'SELECT pg_advisory_xact_lock(2026,1106);',
 'DO $pre$ BEGIN',
 " IF (SELECT count(*) FROM schema_migrations)<>259 OR",
 "  (SELECT jsonb_object_agg(filename,checksum) FROM schema_migrations)",
 '   IS DISTINCT FROM '+q(history)+'::jsonb OR',
 "  to_regprocedure('"+func+"') IS NOT NULL OR",
 "  to_regprocedure('public.g17_post_verified_cogs_engine(uuid,uuid)') IS NULL OR",
 "  to_regprocedure('public.g17_post_full_immediate_refund_engine(uuid,uuid)') IS NULL",
 " THEN RAISE EXCEPTION 'GL274_CANONICAL_ADMISSION_CONFLICT';END IF;",
 'END $pre$;',
 source,
 'INSERT INTO schema_migrations(filename,checksum)',
 ' VALUES('+q(file)+','+q(checksum)+');',
 "DO $post$ BEGIN IF (SELECT count(*) FROM schema_migrations)<>260",
 " THEN RAISE EXCEPTION 'GL274_RECEIPT_INCOMPLETE';END IF;END $post$;",
 'COMMIT;'
 ].join('\n');
 let applied=false;
 try{psql(command,90000);applied=true;}
 catch(e){
  console.error(JSON.stringify({status:'GL274_OWNER_APPLY_UNCERTAIN_READBACK_REQUIRED',
   reason:String(e?.message??e).slice(0,120)}));
  process.exitCode=1;
 }
 const rows=ledger();
 if(applied){
  verify(rows,true);
  check(permissions()==='t|t|t|t|t|t|t|t|t','GL274_POST_ADMISSION_PRIVILEGE_MISMATCH');
  check(psql(countSql)===initial,'GL274_MERCHANT_MONEY_ROWS_CHANGED');
  check(JSON.parse(docker(['inspect',pg]))[0].Id===database.Id,'GL274_PG_CONTAINER_CHANGED');
  console.log(JSON.stringify({status:'GL274_OWNER_ADMISSION_PASS',
   checksum,receipts:260,financialCountsUnchanged:true,
   appExecutionDenied:true,publicExecutionDenied:true,postgresUnchanged:true}));
 }else console.error(JSON.stringify({status:'GL274_OWNER_LEDGER_READBACK',
  receipts:rows.size,receiptMatches:rows.get(file)===checksum}));
}
