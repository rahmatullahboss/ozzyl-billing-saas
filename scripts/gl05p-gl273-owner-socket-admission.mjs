/**
 * GL-05P GL273-only forward migration under canonical owner-socket receipt lock.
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
const file='273_gl_inventory_asset_position_readonly.sql';
const mode=process.argv[2]??'--dry-run';
const fail=reason=>{throw Error(reason);};
const check=(good,reason)=>{if(!good)fail(reason);};
if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
  fail('LOCAL_PRODUCTION_HOST_ONLY');
if(!['--dry-run','--apply','--verify'].includes(mode))fail('INVALID_MIGRATION_MODE');
if(mode==='--apply'&&process.env.OZZYL_GL273_ADMIT!=='YES')
  fail('EXPLICIT_OWNER_MIGRATION_FLAG_REQUIRED');
check(MIGRATION_FILES.length===259&&MIGRATION_FILES.at(-1)===file,
  'GL273_MANIFEST_CHANGED');
const sha=s=>createHash('sha256').update(s).digest('hex');
const earlier=MIGRATION_FILES.slice(0,-1);
const expected=new Map(earlier.map(name=>[name,sha(readFileSync(root+'/sql/'+name))]));
const source=readFileSync(root+'/sql/'+file,'utf8');
const checksum=sha(source);
const pg='ozzyl-billing-postgres-1';
const image='ozzyl-billing:gl05o-invoice-b374b98e-20261205';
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
    check(parts.length===2&&!found.has(parts[0]),'GL273_INVALID_LEDGER_ROW');
    found.set(parts[0],parts[1]);
  }
  return found;
}
function verifyLedger(found,after=false){
  check(found.size===(after?259:258),'GL273_LEDGER_COUNT_MISMATCH');
  for(const [name,value] of expected)
    check(found.get(name)===value,'GL273_HISTORICAL_SHA_DRIFT');
  if(after)check(found.get(file)===checksum,'GL273_SHA_RECEIPT_MISMATCH');
  else check(!found.has(file),'GL273_ALREADY_RECORDED');
  check([...found.keys()].every(k=>expected.has(k)||(after&&k===file)),
    'GL273_UNRECOGNIZED_RECEIPT');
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
check((app.Config.Image===image||(mode==='--verify'&&
   app.Config.Image==='ozzyl-billing:gl05p-inventory-096058a6-20261205'))&&
   app.State.Health?.Status==='healthy',
  'GL273_APP_CHANGED_OR_UNHEALTHY');
check(db.State.Health?.Status==='healthy','GL273_POSTGRES_UNHEALTHY');
verifyLedger(ledger(),mode==='--verify');
const beforeMoney=psql("SELECT (SELECT count(*) FROM public.gl_journal_entries),(SELECT count(*) FROM public.gl_journal_source_audit),(SELECT count(*) FROM public.invoices),(SELECT count(*) FROM public.stock_movements);");
const before=psql(`SELECT
 (to_regprocedure('public.g17_recompute_invoice_source_digest(uuid,uuid)') IS NOT NULL),
 (to_regprocedure('public.g17_recompute_cogs_source_digest(uuid,uuid)') IS NOT NULL),
 (to_regprocedure('public.g17_cogs_journal_reconciliation(uuid,uuid)') IS NOT NULL),
 (to_regprocedure('public.g17_inventory_asset_posted_position(uuid,date)') IS NOT NULL);`);
check(before===(mode==='--verify'?'t|t|t|t':'t|t|t|f'),
  'GL273_SOURCE_DEPENDENCY_OR_TARGET_ALREADY_INSTALLED');
check(psql(`SELECT rolsuper,rolbypassrls FROM pg_roles
  WHERE rolname='ozzyl_app';`)==='f|f','GL273_APP_ROLE_PRIVILEGED');
const backup=spawnSync(process.execPath,
  ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
  {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:512*1024});
check(backup.status===0,'GL273_BACKUP_RESTORE_MARKER_NOT_FRESH');
check(await ready(),'GL273_CURRENT_APP_UNHEALTHY');
if(mode==='--verify'){
    const security=psql(`SELECT
  (to_regprocedure('public.g17_inventory_asset_posted_position(uuid,date)') IS NOT NULL),
  (has_function_privilege('ozzyl_app','public.g17_inventory_asset_posted_position(uuid,date)','EXECUTE')),
  (NOT EXISTS(SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) x
    WHERE p.oid='public.g17_inventory_asset_posted_position(uuid,date)'::regprocedure
    AND x.grantee=0 AND x.privilege_type='EXECUTE')),
  (NOT has_function_privilege('ozzyl_app','public.g17_post_verified_cogs_engine(uuid,uuid)','EXECUTE')),
  (NOT has_function_privilege('ozzyl_app','public.g17_post_immediate_invoice_engine(uuid,uuid)','EXECUTE')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_source_audit','SELECT')),
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_class WHERE oid='public.gl_journal_entries'::regclass),
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_class WHERE oid='public.gl_journal_source_audit'::regclass);`);
    check(security==='t|t|t|t|t|t|t|t|t|t','GL273_AUTH_OR_READONLY_BOUNDARY_FAILED');
    check(beforeMoney.split('|').slice(0,2).every(x=>x==='0'),
      'GL273_UNEXPECTED_EXISTING_MERCHANT_JOURNAL_COUNT');
    console.log(JSON.stringify({status:'GL273_POSTFLIGHT_READBACK_PASS',
      sourceSha256:checksum,ledger:259,sourcePresent:true,appReadOnlyExecuteGranted:true,postingExecuteDenied:true,
      publicExecuteDenied:true,originalReceiptChecksumsMatch:true,
      newMerchantJournals:0,productionChanged:false}));
}else if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'GL273_ADMISSION_DRY_RUN_PASS',
    sourceSha256:checksum,previousLedger:258,targetLedger:259,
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
 IF (SELECT count(*) FROM public.schema_migrations)<>258 OR
    (SELECT jsonb_object_agg(filename,checksum) FROM public.schema_migrations)
      IS DISTINCT FROM ${quote(oldJson)}::jsonb OR
    to_regprocedure('public.g17_recompute_invoice_source_digest(uuid,uuid)') IS NULL OR
    to_regprocedure('public.g17_recompute_cogs_source_digest(uuid,uuid)') IS NULL OR
    to_regprocedure('public.g17_inventory_asset_posted_position(uuid,date)') IS NOT NULL
 THEN RAISE EXCEPTION 'GL273_PRE_ADMISSION_CHECK_FAILED';
 END IF;
END $guard$;
${source}
INSERT INTO public.schema_migrations(filename,checksum)
VALUES(${quote(file)},${quote(checksum)});
DO $finish$
BEGIN
 IF (SELECT count(*) FROM public.schema_migrations)<>259 THEN
   RAISE EXCEPTION 'GL273_RECEIPT_COUNT_INCOMPLETE';
 END IF;
END $finish$;
COMMIT;`;
  let completed=false;
  try{
    psql(transaction,80000);completed=true;
  }catch(e){
    console.error(JSON.stringify({status:'GL273_APPLY_OUTCOME_REJECTED_OR_UNCERTAIN',
      reason:String(e?.message??e).slice(0,130),retryProhibitedWithoutReadback:true}));
    process.exitCode=1;
  }
  const found=ledger();
  if(!completed){
    console.error(JSON.stringify({status:'GL273_LEDGER_READBACK',
      installed:found.size,receiptMatches:found.get(file)===checksum}));
  }else{
    verifyLedger(found,true);
    check(psql("SELECT (SELECT count(*) FROM public.gl_journal_entries),(SELECT count(*) FROM public.gl_journal_source_audit),(SELECT count(*) FROM public.invoices),(SELECT count(*) FROM public.stock_movements);")===beforeMoney,
      'GL273_MERCHANT_FINANCIAL_COUNTS_CHANGED');
    const security=psql(`SELECT
  (to_regprocedure('public.g17_inventory_asset_posted_position(uuid,date)') IS NOT NULL),
  (has_function_privilege('ozzyl_app','public.g17_inventory_asset_posted_position(uuid,date)','EXECUTE')),
  (NOT EXISTS(SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) x
    WHERE p.oid='public.g17_inventory_asset_posted_position(uuid,date)'::regprocedure
    AND x.grantee=0 AND x.privilege_type='EXECUTE')),
  (NOT has_function_privilege('ozzyl_app','public.g17_post_verified_cogs_engine(uuid,uuid)','EXECUTE')),
  (NOT has_function_privilege('ozzyl_app','public.g17_post_immediate_invoice_engine(uuid,uuid)','EXECUTE')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')),
  (NOT has_table_privilege('ozzyl_app','public.gl_journal_source_audit','SELECT')),
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_class WHERE oid='public.gl_journal_entries'::regclass),
  (SELECT relrowsecurity AND relforcerowsecurity
   FROM pg_class WHERE oid='public.gl_journal_source_audit'::regclass);`);
    check(security==='t|t|t|t|t|t|t|t|t|t','GL273_AUTH_OR_READONLY_BOUNDARY_FAILED');
    check(JSON.parse(docker(['inspect',pg]))[0].Id===db.Id,
      'GL273_POSTGRES_CONTAINER_CHANGED');
    console.log(JSON.stringify({status:'GL273_ADMISSION_PASS',
      sourceSha256:checksum,ledger:259,merchantFinancialCountsUnchanged:true,inventoryAssetNumericParityReadOnly:true,rlsForced:true,
      genericAppPostingExecuteDenied:true,readOnlyFunctionGranted:true,financialPostingDisabled:true,
      postgresqlContainerUnchanged:true}));
  }
}
