/** GL05Z: restricted, additive read-only SQL276 owner-socket admission.
 * Must never skip OPS01-owned SQL275, call financial posting or alter app roles.
 * Dry-run default. Explicit owner authorization required for --apply.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file='276_gl_cogs_reversal_journal_readback_readonly.sql';
const mode=process.argv[2]??'--dry-run';
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
check(hostname()==='pcare'&&!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,
 'LOCAL_PCARE_HOST_REQUIRED');
check(['--dry-run','--apply','--verify'].includes(mode),'INVALID_MODE');
if(mode==='--apply')check(process.env.OZZYL_GL276_ADMIT==='YES','GL276_OWNER_ADMISSION_FLAG_REQUIRED');
check(MIGRATION_FILES.length===262&&MIGRATION_FILES.at(-1)===file,
 'GL276_CANONICAL_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const prior=new Map(MIGRATION_FILES.slice(0,-1).map(f=>[f,sha(readFileSync(root+'/sql/'+f))]));
const sql=readFileSync(root+'/sql/'+file,'utf8'),digest=sha(sql);
const target='public.g17_cogs_reversal_journal_readback(uuid,uuid)';
function docker(args,input,timeout=15000){
 const result=spawnSync('docker',args,{cwd:root,input,encoding:'utf8',
  timeout,maxBuffer:5*1024*1024});
 check(!result.error&&result.status===0,
  'DOCKER_'+args[0]+'_FAILED_'+String(result.status??result.error?.code));
 return result.stdout.trim();
}
function psql(sql,timeout=15000){
 return docker(['exec','-i','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing'],sql,timeout);
}
function receipts(){
 const rows=new Map();
 for(const line of psql('SELECT filename,checksum FROM schema_migrations ORDER BY filename').split('\n')){
  if(!line)continue;
  const pair=line.split('|');
  check(pair.length===2&&!rows.has(pair[0]),'INVALID_MIGRATION_RECEIPT');
  rows.set(pair[0],pair[1]);
 }
 return rows;
}
function verifyHistory(rows,after=false){
 check(rows.size===(after?262:261),
  rows.size===260?'GL276_SQL275_PREREQUISITE_NOT_ADMITTED':'GL276_CANONICAL_LEDGER_COUNT_CONFLICT');
 for(const [f,sum] of prior)check(rows.get(f)===sum,'GL276_HISTORICAL_SOURCE_CHECKSUM_DRIFT');
 check(after?rows.get(file)===digest:!rows.has(file),'GL276_TARGET_RECEIPT_CONFLICT');
 check([...rows.keys()].every(x=>prior.has(x)||(after&&x===file)),
  'GL276_UNKNOWN_MIGRATION_ROW');
}
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const pg=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
const beforeImage='ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206';
const releaseImage='ozzyl-billing:gl05z-reversal-readback-def208db-20261206';
const combinedImage='ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206';
const partialCoverageImage='ozzyl-billing:gl05ab-partial-source-b2ffdf53-20261206';
check(app.Config.Image===beforeImage||mode==='--verify'&&
 [releaseImage,combinedImage,partialCoverageImage].includes(app.Config.Image),
 'GL276_APP_SOURCE_IMAGE_CHANGED');
check(app.State.Health?.Status==='healthy'&&pg.State.Health?.Status==='healthy',
 'GL276_APP_OR_DB_UNHEALTHY');
verifyHistory(receipts(),mode==='--verify');
const present=psql("SELECT (to_regprocedure('"+target+"') IS NOT NULL),"+
 " (to_regprocedure('public.g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)') IS NOT NULL);");
check(present===(mode==='--verify'?'t|t':'f|t'),
 'GL276_DEPENDENCY_OR_FUNCTION_ALREADY_PRESENT');
const countSql="SELECT (SELECT count(*) FROM gl_journal_entries),"+
 " (SELECT count(*) FROM gl_journal_source_audit),"+
 " (SELECT count(*) FROM invoices),"+
 " (SELECT count(*) FROM stock_movements),"+
 " (SELECT count(*) FROM refund_records);";
const beforeMoney=psql(countSql);
const backup=spawnSync(process.execPath,
 ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:13000,maxBuffer:1024*1024});
check(backup.status===0,'GL276_FRESH_BACKUP_REQUIRED');
const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
try{
 const response=await fetch('http://127.0.0.1:18788/api/ready',{signal:controller.signal});
 check(response.status===200&&(await response.json()).ok===true,'GL276_APP_READY_FAILED');
}finally{clearTimeout(timer);}
function privileges(){
 return psql([
 "SELECT",
 " (to_regprocedure('"+target+"') IS NOT NULL),",
 " has_function_privilege('ozzyl_app','"+target+"','EXECUTE'),",
 " (NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL",
 "  aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a",
 "  WHERE p.oid='"+target+"'::regprocedure",
 "   AND a.grantee=0 AND a.privilege_type='EXECUTE')),",
 " (NOT has_function_privilege('ozzyl_app',",
 "   'public.g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)','EXECUTE')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_source_audit','SELECT')),",
 " (NOT has_table_privilege('ozzyl_app','public.gl_journal_source_audit','INSERT')),",
 " (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class",
 "   WHERE oid='public.gl_journal_entries'::regclass)"
 ].join('\n')+';');
}
if(mode==='--dry-run'){
 console.log(JSON.stringify({status:'GL276_ADMISSION_DRY_RUN_PASS',
  checksum:digest,previousReceipts:261,targetReceipts:262,
  backupVerified:true,appAndPgHealthy:true,postgresChanged:false,
  financialMutation:false,productionChanged:false}));
}else if(mode==='--verify'){
 check(privileges()==='t|t|t|t|t|t|t|t|t','GL276_POSTFLIGHT_SECURITY_FAILED');
 console.log(JSON.stringify({status:'GL276_ADMISSION_VERIFY_PASS',checksum:digest,
  ledger:262,readOnlyOwnerFunctionGranted:true,postingDenied:true,
  financialMutation:false}));
}else{
 const quote=x=>"'"+x.replaceAll("'","''")+"'";
 const expectedJson=JSON.stringify(Object.fromEntries(prior));
 const statement=[
 'BEGIN;',"SET LOCAL statement_timeout='20000ms';",
 "SET LOCAL lock_timeout='4000ms';",
 'SELECT pg_advisory_xact_lock(2026,1106);',
 'DO $guard$ BEGIN',
 ' IF (SELECT count(*) FROM schema_migrations)<>261 OR',
 ' (SELECT jsonb_object_agg(filename,checksum) FROM schema_migrations)',
 '  IS DISTINCT FROM '+quote(expectedJson)+'::jsonb OR',
 " to_regprocedure('"+target+"') IS NOT NULL OR",
 " to_regprocedure('public.g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)') IS NULL",
 " THEN RAISE EXCEPTION 'GL276_WRITER_OR_HISTORY_CONFLICT';END IF;",
 'END $guard$;',sql,
 'INSERT INTO schema_migrations(filename,checksum) VALUES('+quote(file)+','+quote(digest)+');',
 "DO $confirm$ BEGIN IF (SELECT count(*) FROM schema_migrations)<>262",
 " THEN RAISE EXCEPTION 'GL276_RECEIPT_NOT_COMMITTED';END IF;END $confirm$;",
 'COMMIT;'
 ].join('\n');
 let applied=false;
 try{psql(statement,70000);applied=true;}
 catch(e){
  console.error(JSON.stringify({status:'GL276_APPLY_OUTCOME_UNCERTAIN_READBACK_REQUIRED',
   reason:String(e?.message??e).slice(0,100)}));
  process.exitCode=1;
 }
 const actual=receipts();
 if(applied){
  verifyHistory(actual,true);
  check(privileges()==='t|t|t|t|t|t|t|t|t','GL276_PRIVILEGE_DRIFT');
  check(psql(countSql)===beforeMoney,'GL276_MERCHANT_ACCOUNTING_COUNTS_CHANGED');
  check(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id===pg.Id,
   'GL276_PG_CONTAINER_CHANGED');
  console.log(JSON.stringify({status:'GL276_ADMISSION_PASS',checksum:digest,
   ledger:262,merchantMoneyUnchanged:true,readOnlySource:true,appPostingDenied:true}));
 }else console.error(JSON.stringify({status:'GL276_LEDGER_READBACK',
  ledger:actual.size,receiptPresent:actual.get(file)===digest}));
}
