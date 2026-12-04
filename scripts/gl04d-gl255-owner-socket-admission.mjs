/**
 * GL-04 GL255-only forward migration under canonical owner-socket receipt lock.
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
const file='255_gl_opening_reference_review_only.sql';
const mode=process.argv[2]??'--dry-run';
const fail=reason=>{throw Error(reason);};
const check=(good,reason)=>{if(!good)fail(reason);};
if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
  fail('LOCAL_PRODUCTION_HOST_ONLY');
if(!['--dry-run','--apply'].includes(mode))fail('INVALID_MIGRATION_MODE');
if(mode==='--apply'&&process.env.OZZYL_GL255_ADMIT!=='YES')
  fail('EXPLICIT_OWNER_MIGRATION_FLAG_REQUIRED');
check(MIGRATION_FILES.length===241&&MIGRATION_FILES.at(-1)===file,
  'GL255_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const earlier=MIGRATION_FILES.slice(0,-1);
const expected=new Map(earlier.map(name=>[name,sha(readFileSync(root+'/sql/'+name))]));
const source=readFileSync(root+'/sql/'+file,'utf8');
const checksum=sha(source);
const pg='ozzyl-billing-postgres-1';
const image='ozzyl-billing:gl04c-assets-ap-5c805519-20261204';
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
    check(parts.length===2&&!found.has(parts[0]),'GL255_INVALID_LEDGER_ROW');
    found.set(parts[0],parts[1]);
  }
  return found;
}
function verifyLedger(found,after=false){
  check(found.size===(after?241:240),'GL255_LEDGER_COUNT_MISMATCH');
  for(const [name,value] of expected)
    check(found.get(name)===value,'GL255_HISTORICAL_SHA_DRIFT');
  if(after)check(found.get(file)===checksum,'GL255_SHA_RECEIPT_MISMATCH');
  else check(!found.has(file),'GL255_ALREADY_RECORDED');
  check([...found.keys()].every(k=>expected.has(k)||(after&&k===file)),
    'GL255_UNRECOGNIZED_RECEIPT');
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
  'GL255_PREVIOUS_APP_CHANGED_OR_UNHEALTHY');
check(db.State.Health?.Status==='healthy','GL255_POSTGRES_UNHEALTHY');
verifyLedger(ledger());
const before=psql(`SELECT (to_regclass('public.gl_chart_accounts') IS NOT NULL)::text,
  (to_regprocedure('public.g17_chart_owner_authorized(uuid)') IS NOT NULL)::text,
  (to_regclass('public.gl_fiscal_policies') IS NOT NULL)::text,
  (to_regclass('public.gl_opening_drafts') IS NOT NULL)::text,
  (to_regclass('public.gl_opening_review_events') IS NOT NULL)::text,
  (to_regprocedure('public.g17_opening_review_add(uuid,uuid,bigint,integer,text,text)') IS NOT NULL)::text;`);
check(before==='true|true|true|true|false|false',
  'GL255_DEPENDENCY_MISSING_OR_TARGET_ALREADY_EXISTS');
check(psql(`SELECT rolsuper,rolbypassrls FROM pg_roles
  WHERE rolname='ozzyl_app';`)==='f|f','GL255_APP_ROLE_PRIVILEGED');
const backup=spawnSync(process.execPath,
  ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
  {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:512*1024});
check(backup.status===0,'GL255_BACKUP_RESTORE_MARKER_NOT_FRESH');
check(await ready(),'GL255_CURRENT_APP_UNHEALTHY');
if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'GL255_ADMISSION_DRY_RUN_PASS',
    sourceSha256:checksum,previousLedger:240,targetLedger:241,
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
 IF (SELECT count(*) FROM public.schema_migrations)<>240 OR
    (SELECT jsonb_object_agg(filename,checksum) FROM public.schema_migrations)
      IS DISTINCT FROM ${quote(oldJson)}::jsonb OR
    to_regclass('public.gl_fiscal_policies') IS NULL OR
    to_regclass('public.gl_opening_drafts') IS NULL OR
    to_regclass('public.gl_opening_review_events') IS NOT NULL OR
    to_regprocedure('public.g17_opening_review_add(uuid,uuid,bigint,integer,text,text)') IS NOT NULL OR
    to_regprocedure('public.g17_opening_review_list(uuid,bigint,integer)') IS NOT NULL OR
    to_regprocedure('public.g17_chart_owner_authorized(uuid)') IS NULL
 THEN RAISE EXCEPTION 'GL255_IMMUTABLE_PRE_ADMISSION_CHECK_FAILED';
 END IF;
END $guard$;
${source}
INSERT INTO public.schema_migrations(filename,checksum)
VALUES(${quote(file)},${quote(checksum)});
DO $finish$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>241 THEN
   RAISE EXCEPTION 'GL255_RECEIPT_COUNT_INCOMPLETE';
 END IF;
END $finish$;
COMMIT;`;
  let completed=false;
  try{
    psql(transaction,80000);completed=true;
  }catch(e){
    console.error(JSON.stringify({status:'GL255_APPLY_OUTCOME_REJECTED_OR_UNCERTAIN',
      reason:String(e?.message??e).slice(0,130),retryProhibitedWithoutReadback:true}));
    process.exitCode=1;
  }
  const found=ledger();
  if(!completed){
    console.error(JSON.stringify({status:'GL255_LEDGER_READBACK',
      installed:found.size,receiptMatches:found.get(file)===checksum}));
  }else{
    verifyLedger(found,true);
    const security=psql(`SELECT
      (SELECT count(*)=0 FROM public.gl_opening_review_events),
      (SELECT relrowsecurity AND relforcerowsecurity
        FROM pg_class WHERE oid='public.gl_opening_review_events'::regclass),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_review_events','SELECT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_review_events','INSERT')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_review_events','UPDATE')),
      (NOT has_table_privilege('ozzyl_app','public.gl_opening_review_events','DELETE')),
      (NOT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='gl_opening_review_events'
          AND column_name IN ('balance_minor','amount_minor','closed_at',
            'posting_status','open_period','journal_id')));`);
    check(security==='t|t|t|t|t|t|t','GL255_POST_ADMISSION_SECURITY_INCOMPLETE');
    check(JSON.parse(docker(['inspect',pg]))[0].Id===db.Id,
      'GL255_POSTGRES_CONTAINER_CHANGED');
    console.log(JSON.stringify({status:'GL255_ADMISSION_PASS',
      sourceSha256:checksum,ledger:241,emptyReviewEvents:true,rlsForced:true,
      genericAppDirectTableAccess:false,financialPostingDisabled:true,
      postgresqlContainerUnchanged:true}));
  }
}
