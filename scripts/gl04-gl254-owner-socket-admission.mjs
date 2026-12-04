/**
 * GL-04 GL254-only forward migration under canonical owner-socket receipt lock.
 * Historical SQL is read for SHA, NEVER replayed. No secret file access.
 * --dry-run default, --apply requires explicit local operator flag.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file='254_gl_opening_draft_persistence_only.sql';
const mode=process.argv[2]??'--dry-run';
const fail=reason=>{throw Error(reason);};
const check=(good,reason)=>{if(!good)fail(reason);};
if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
  fail('LOCAL_PRODUCTION_HOST_ONLY');
if(!['--dry-run','--apply'].includes(mode))fail('INVALID_MIGRATION_MODE');
if(mode==='--apply'&&process.env.OZZYL_GL254_ADMIT!=='YES')
  fail('EXPLICIT_OWNER_MIGRATION_FLAG_REQUIRED');
check(MIGRATION_FILES.length===240&&MIGRATION_FILES.at(-1)===file,
  'GL254_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const earlier=MIGRATION_FILES.slice(0,-1);
const expected=new Map(earlier.map(name=>[name,sha(readFileSync(root+'/sql/'+name))]));
const source=readFileSync(root+'/sql/'+file,'utf8');
const checksum=sha(source);
const pg='ozzyl-billing-postgres-1';
const image='ozzyl-billing:v11-12-opening-draft-f751f7aa-20261204';
function docker(args,{input,timeout=15000}={}){
  const r=spawnSync('docker',args,{cwd:root,input,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  check(!r.error&&r.status===0,'DOCKER_'+args[0].toUpperCase()+'_FAILED_'+String(r.status??r.error?.code));
  return r.stdout.trim();
}
function psql(sql,timeout=15000){
  return docker(['exec','-i',pg,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
    '-U','ozzyl_owner','-d','ozzyl_billing'],{input:sql,timeout});
}
function ledger(){
  const found=new Map();
  for(const line of psql('SELECT filename,checksum FROM schema_migrations ORDER BY filename;').split('\n')){
    if(!line)continue;
    const parts=line.split('|');
    check(parts.length===2&&!found.has(parts[0]),'GL254_INVALID_LEDGER_ROW');
    found.set(parts[0],parts[1]);
  }
  return found;
}
function verifyLedger(found,after=false){
  check(found.size===(after?240:239),'GL254_LEDGER_COUNT_MISMATCH');
  for(const [name,value] of expected)
    check(found.get(name)===value,'GL254_HISTORICAL_SHA_DRIFT');
  if(after)check(found.get(file)===checksum,'GL254_SHA_RECEIPT_MISMATCH');
  else check(!found.has(file),'GL254_ALREADY_RECORDED');
  check([...found.keys()].every(k=>expected.has(k)||(after&&k===file)),
    'GL254_UNRECOGNIZED_RECEIPT');
}
async function ready(){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),2800);
  try{
    const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:c.signal});
    return r.status===200&&(await r.json()).ok===true;
  }catch{return false;}finally{clearTimeout(timer);}
}
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const db=JSON.parse(docker(['inspect',pg]))[0];
check(app.Config.Image===image&&app.State.Health?.Status==='healthy',
  'GL254_PREVIOUS_APP_CHANGED_OR_UNHEALTHY');
check(db.State.Health?.Status==='healthy','GL254_POSTGRES_UNHEALTHY');
verifyLedger(ledger());
const before=psql(`SELECT (to_regclass('public.gl_chart_accounts') IS NOT NULL)::text,
  (to_regprocedure('public.g17_chart_owner_authorized(uuid)') IS NOT NULL)::text,
  (to_regclass('public.gl_fiscal_policies') IS NOT NULL)::text,
  (to_regclass('public.gl_opening_drafts') IS NOT NULL)::text,
  (to_regprocedure('public.g17_opening_draft_get(uuid)') IS NOT NULL)::text,
  (to_regprocedure('public.g17_opening_draft_put(uuid,date,bigint,jsonb,bigint)') IS NOT NULL)::text;`);
check(before==='true|true|true|false|false|false',
  'GL254_DEPENDENCY_MISSING_OR_TARGET_ALREADY_EXISTS');
check(psql(`SELECT rolsuper,rolbypassrls FROM pg_roles
  WHERE rolname='ozzyl_app';`)==='f|f','GL254_APP_ROLE_PRIVILEGED');
const backup=spawnSync(process.execPath,
  ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
  {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:512*1024});
check(backup.status===0,'GL254_BACKUP_RESTORE_MARKER_NOT_FRESH');
check(await ready(),'GL254_CURRENT_APP_UNHEALTHY');
if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'GL254_ADMISSION_DRY_RUN_PASS',
    sourceSha256:checksum,previousLedger:239,targetLedger:240,
    backupVerified:true,ownerSocketOnly:true,previousAppHealthy:true,
    PostgreSQLHealthy:true,productionChanged:false}));
}else{
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const oldJson=JSON.stringify(Object.fromEntries(expected));
  const transaction=`BEGIN;
SET LOCAL statement_timeout='20000ms';
SET LOCAL lock_timeout='4000ms';
SELECT pg_advisory_xact_lock(2026,1106);
DO $guard$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>239 OR
    (SELECT jsonb_object_agg(filename,checksum) FROM public.schema_migrations)
      IS DISTINCT FROM ${quote(oldJson)}::jsonb OR
    to_regclass('public.gl_fiscal_policies') IS NULL OR
    to_regclass('public.gl_opening_drafts') IS NOT NULL OR
    to_regprocedure('public.g17_opening_draft_get(uuid)') IS NOT NULL OR
    to_regprocedure('public.g17_opening_draft_put(uuid,date,bigint,jsonb,bigint)') IS NOT NULL OR
    to_regprocedure('public.g17_chart_owner_authorized(uuid)') IS NULL
 THEN RAISE EXCEPTION 'GL254_IMMUTABLE_PRE_ADMISSION_CHECK_FAILED';
 END IF;
END $guard$;
${source}
INSERT INTO public.schema_migrations(filename,checksum)
VALUES(${quote(file)},${quote(checksum)});
DO $finish$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>240 THEN
   RAISE EXCEPTION 'GL254_RECEIPT_COUNT_INCOMPLETE';
 END IF;
END $finish$;
COMMIT;`;
  let completed=false;
  try{
    psql(transaction,80000);completed=true;
  }catch(e){
    console.error(JSON.stringify({status:'GL254_APPLY_OUTCOME_REJECTED_OR_UNCERTAIN',
      reason:String(e?.message??e).slice(0,130),retryProhibitedWithoutReadback:true}));
    process.exitCode=1;
  }
  const found=ledger();
  if(!completed){
    console.error(JSON.stringify({status:'GL254_LEDGER_READBACK',
      installed:found.size,receiptMatches:found.get(file)===checksum}));
  }else{
    verifyLedger(found,true);
    const security=psql(`SELECT
      (SELECT count(*)=0 FROM public.gl_opening_drafts),
      (SELECT relrowsecurity AND relforcerowsecurity
        FROM pg_class WHERE oid='public.gl_opening_drafts'::regclass),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_drafts','SELECT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_drafts','INSERT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_drafts','UPDATE')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_drafts','DELETE')),
      (NOT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='gl_opening_drafts'
          AND column_name IN ('balance_minor','amount_minor','closed_at',
            'posting_status','open_period','journal_id')));`);
    check(security==='t|t|t|t|t|t|t','GL254_POST_ADMISSION_SECURITY_INCOMPLETE');
    check(JSON.parse(docker(['inspect',pg]))[0].Id===db.Id,
      'GL254_POSTGRES_CONTAINER_CHANGED');
    console.log(JSON.stringify({status:'GL254_ADMISSION_PASS',
      sourceSha256:checksum,ledger:240,emptyDrafts:true,rlsForced:true,
      genericAppDirectTableAccess:false,financialPostingDisabled:true,
      postgresqlContainerUnchanged:true}));
  }
}
