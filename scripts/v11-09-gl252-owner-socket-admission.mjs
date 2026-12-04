/**
 * GL252-only forward migration using canonical PostgreSQL OWNER unix socket.
 * No secrets, no owner DB URL or credential file access, no historical replays.
 * Exact source checksum lock, 237-to-238 receipt and safety verification.
 *
 * --dry-run by default; --apply needs explicit owner-approved host flag.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const filename='252_gl_owner_chart_config_only.sql';
const mode=process.argv[2]??'--dry-run';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=why=>{throw Error(why);};
if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
  fail('LOCAL_PRODUCTION_HOST_ONLY');
if(!['--dry-run','--apply'].includes(mode))fail('INVALID_ADMISSION_MODE');
if(mode==='--apply'&&process.env.OZZYL_GL252_ADMIT!=='YES')
  fail('EXPLICIT_OWNER_MIGRATION_ADMISSION_REQUIRED');
if(MIGRATION_FILES.length!==238||MIGRATION_FILES.at(-1)!==filename)
  fail('UNEXPECTED_MIGRATION_MANIFEST');
const earlier=MIGRATION_FILES.slice(0,-1);
const source=readFileSync(root+'/sql/'+filename,'utf8');
const checksum=hash(source);
const expected=new Map(earlier.map(file=>[file,hash(readFileSync(root+'/sql/'+file))]));
const postgres='ozzyl-billing-postgres-1';
const image='ozzyl-billing:v11-08-gl-readiness-25f5716-20261204';
const check=(condition,why)=>{if(!condition)fail(why);};
function docker(args,{input,timeout=15000}={}){
  const r=spawnSync('docker',args,{cwd:root,input,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  if(r.error||r.status!==0)fail('DOCKER_'+args[0]+'_FAILED_'+String(r.status??r.error?.code));
  return r.stdout.trim();
}
function psql(sql,{timeout=15000}={}){
  return docker(['exec','-i',postgres,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
    '-U','ozzyl_owner','-d','ozzyl_billing'],{input:sql,timeout});
}
function ledger(){
  const map=new Map();
  for(const line of psql('SELECT filename,checksum FROM schema_migrations ORDER BY filename;').split('\n')){
    if(!line)continue;
    const v=line.split('|');
    check(v.length===2&&!map.has(v[0]),'BAD_SCHEMA_LEDGER');
    map.set(v[0],v[1]);
  }
  return map;
}
function confirmExpected(map,after=false){
  check(map.size===(after?238:237),'GL252_LEDGER_COUNT_CHANGED');
  for(const [file,sum] of expected)
    check(map.get(file)===sum,'HISTORICAL_MIGRATION_SHA_DRIFT');
  if(after)check(map.get(filename)===checksum,'GL252_RECEIPT_SHA_MISMATCH');
  else check(!map.has(filename),'GL252_RECEIPT_ALREADY_PRESENT');
  check([...map.keys()].every(file=>expected.has(file)||after&&file===filename),
    'GL252_UNRECOGNIZED_LEDGER');
}
async function ready(){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),2800);
  try{const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:c.signal});
    return r.status===200&&(await r.json()).ok===true;}
  catch{return false;}finally{clearTimeout(timer);}
}
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const pg=JSON.parse(docker(['inspect',postgres]))[0];
check(app.Config.Image===image&&app.State.Health?.Status==='healthy','EXPECTED_PREVIOUS_APP_NOT_LIVE_HEALTHY');
check(pg.State.Health?.Status==='healthy','PRODUCTION_POSTGRES_NOT_HEALTHY');
const before=ledger();
confirmExpected(before);
const present=psql(`SELECT (to_regclass('public.gl_chart_accounts') IS NOT NULL)::text,
  (to_regprocedure('public.g17_chart_accounts_list(uuid)') IS NOT NULL)::text,
  (to_regprocedure('public.g17_chart_account_put(uuid,uuid,text,text,text,boolean,bigint)') IS NOT NULL)::text;`);
check(present==='false|false|false','GL252_SCHEMA_ALREADY_PRESENT');
const role=psql(`SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app';`);
check(role==='f|f','GENERIC_APP_ROLE_PRIVILEGED');
const backup=spawnSync(process.execPath,
 ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:512*1024});
check(backup.status===0,'FRESH_ENCRYPTED_DB_MEDIA_RECOVERY_REQUIRED');
check(await ready(),'LIVE_APP_READINESS_FAILED');
if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'GL252_ADMISSION_DRY_RUN_PASS',
    exactSqlSha:checksum,previousLedger:237,targetLedger:238,
    appImageUnchanged:true,productionChanged:false,backupVerified:true,
    pgHealthy:true,roleSafe:true,namespaceAvailable:true}));
}else{
  // Revalidate EVERY installed receipt *under the canonical migration lock*
  // before executing source SQL. No secret parameters or caller input in SQL.
  const json=JSON.stringify(Object.fromEntries(expected));
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const transaction=`BEGIN;
SET LOCAL statement_timeout='20000ms';
SET LOCAL lock_timeout='4000ms';
SELECT pg_advisory_xact_lock(2026,1106);
DO $guard$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>237 OR
    (SELECT jsonb_object_agg(filename,checksum) FROM public.schema_migrations)
      IS DISTINCT FROM ${quote(json)}::jsonb OR
    to_regclass('public.gl_chart_accounts') IS NOT NULL OR
    to_regprocedure('public.g17_chart_accounts_list(uuid)') IS NOT NULL OR
    to_regprocedure('public.g17_chart_account_put(uuid,uuid,text,text,text,boolean,bigint)') IS NOT NULL
 THEN RAISE EXCEPTION 'GL252_IMMUTABLE_PRE_ADMISSION_CHECK_FAILED';
 END IF;
END $guard$;
${source}
INSERT INTO public.schema_migrations(filename,checksum)
VALUES(${quote(filename)},${quote(checksum)});
DO $finish$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>238 THEN
   RAISE EXCEPTION 'GL252_RECEIPT_COUNT_INCOMPLETE';
 END IF;
END $finish$;
COMMIT;`;
  // On lost COMMIT acknowledgement, do NOT blindly reattempt the write.
  let completed=false;
  try{
    psql(transaction,{timeout:80000});
    completed=true;
  }catch(error){
    console.error(JSON.stringify({status:'GL252_ADMISSION_RESULT_UNCERTAIN_OR_REJECTED',
      reason:String(error?.message??error).slice(0,120),
      doNotRetryWithoutLedgerVerification:true}));
    process.exitCode=1;
  }
  const later=ledger();
  if(completed){
    confirmExpected(later,true);
    const checkSql=`SELECT
      (SELECT count(*)::int=0 FROM public.gl_chart_accounts),
      (SELECT relrowsecurity AND relforcerowsecurity
        FROM pg_class WHERE oid='public.gl_chart_accounts'::regclass),
      (NOT has_table_privilege('ozzyl_app','public.gl_chart_accounts','SELECT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_chart_accounts','INSERT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_chart_accounts','UPDATE')),
      (NOT has_table_privilege('ozzyl_app','public.gl_chart_accounts','DELETE')),
      (NOT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='gl_chart_accounts'
          AND column_name IN('amount_minor','balance_minor','debit_minor',
            'credit_minor','opening_balance_minor')));`;
    check(psql(checkSql)==='t|t|t|t|t|t|t','GL252_SECURITY_OR_NO_BALANCE_POSTCHECK_FAILED');
    check(JSON.parse(docker(['inspect',postgres]))[0].Id===pg.Id,
      'POSTGRES_CONTAINER_CHANGED');
    console.log(JSON.stringify({status:'GL252_ADMISSION_PASS',
      filename,checksum,ledger:238,emptyChart:true,rlsForced:true,
      genericAppTableAccess:false,noBalanceSchema:true,postgresUnchanged:true}));
  }else{
    console.error(JSON.stringify({status:'GL252_LEDGER_READBACK',
      installed:later.size,gl252ReceiptMatches:later.get(filename)===checksum}));
  }
}
