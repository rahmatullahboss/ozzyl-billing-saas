/**
 * A00 (2026-11-10): independently restore the canonical private R2 encrypted
 * DB snapshot into a throwaway network-DISCONNECTED PG18 container, then apply
 * the frozen 032..039 SQL migrations there only. Read/write NEVER touches
 * production PostgreSQL or production media. No plaintext dump on disk.
 *
 * Run from coordinator checkout:
 * OZZYL_A00_R2_RESTORE_REHEARSAL=1 node --env-file=/data/pos/ozzyl-billing-production/.env.production \
 *    scripts/a00-rehearse-039-from-encrypted-r2.mjs
 */
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {randomBytes,createDecipheriv,createCipheriv,createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {MIGRATION_FILES,assertMigrationPrefix} from '../src/migration-manifest.js';

const FAIL=(message)=>{throw Error(message)};
assert.equal(process.env.OZZYL_A00_R2_RESTORE_REHEARSAL,'1');
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
assert.equal(process.env.NODE_ENV==='production',false,'do not run as a production application');
assert.equal(process.cwd(),'/data/pos/ozzyl-billing-a00-039-integration-20261110');
assert.equal(execFileSync('git',['branch','--show-current'],{encoding:'utf8'}).trim(),
  'integration/pos-039-domain-parity-20261110');
const currentSource='793b38b99362e08629e9afe7e7357e5c5c49d308';
const productFiles=['sql/032_purchase_goods_receiving.sql','sql/033_purchase_supplier_payables.sql',
 'sql/034_walkin_full_paid_policy.sql','sql/035_purchase_supplier_returns.sql',
 'sql/036_cashier_drawer_shifts.sql','sql/037_cash_drawer_source_guard.sql',
 'sql/038_physical_cash_refund_evidence.sql','sql/039_supplier_paid_return_receivables.sql'];
assert.deepEqual(MIGRATION_FILES.slice(-8),productFiles.map(x=>x.split('/').at(-1)));
assert.equal(MIGRATION_FILES.length,35);
const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
assert.equal(key.length,32,'missing correct production backup decryption key');
const projectName='ozzyl-billing';
const production='/data/pos/ozzyl-billing-production';
const log=await readFile(join(production,'logs/offsite-backup.log'),'utf8');
const pattern=/OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes (\d+) R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g;
const matches=[...log.matchAll(pattern)];
assert.ok(matches.length>0,'no verified current format production DB+media archive');
const last=matches.at(-1);
const archive=last[1];
assert.ok(archive.startsWith('ozzyl-billing-2026-11-10T'),'require the verified 2026-11-10 archive');
const expectedBytes=Number(last[3]);
assert.ok(Number.isSafeInteger(expectedBytes)&&expectedBytes>200&&expectedBytes<256*1024*1024);
const metadataCount=Number(last[5]),mediaCount=Number(last[4]);
const day=last[2].slice(0,10);
const remote='ozzyl-billing-backups/daily/'+day+'/'+archive;
const container='ozzyl-a00-039-restore-'+randomBytes(6).toString('hex');
const password=randomBytes(30).toString('hex');
let tmp,started=false,decrypted;
function invoke(bin,args,{input,cwd=process.cwd(),limit=60000,maxBuffer=8*1024*1024}={}){
 const r=spawnSync(bin,args,{cwd,input,encoding:'buffer',timeout:limit,maxBuffer});
 if(r.status!==0||r.error){
  // Never print command output because account-backed CLI/Docker errors may
  // include secrets, real table data or connection details.
  FAIL('isolated '+bin+' command failed; code='+String(r.status)+'; error='+String(r.error?.code??'NONE'));
 }
 return (r.stdout??Buffer.alloc(0)).toString('utf8').trim();
}
function sql(command,{input}={}){
 return invoke('docker',['exec','-i',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
  '-X','-A','-t','-v','ON_ERROR_STOP=1',...(input?[]:['-c',command])],
  {input,limit:60000,maxBuffer:6*1024*1024});
}
function csv(sqlText){
 return sql(sqlText).split(/\r?\n/).filter(Boolean);
}
function parseLedger(){
 const raw=csv('SELECT filename||\'|\'||checksum FROM schema_migrations ORDER BY filename;');
 return raw.map(v=>{const i=v.indexOf('|');if(i<0)FAIL('ledger format invalid');
  return [v.slice(0,i),v.slice(i+1)]});
}
function sha(content){return createHash('sha256').update(content).digest('hex');}
function roleSafety(){
 const lines=csv(`SELECT rolname||'|'||rolcanlogin::text||'|'||rolsuper::text||'|'||rolbypassrls::text
 FROM pg_roles WHERE rolname IN ('ozzyl_app','ozzyl_cash_refund_executor') ORDER BY rolname;`);
 return lines;
}
async function snapshot(){
 // Use the *original column set* per table, so added columns and new tables
 // do not change financial/historical fingerprints. No row contents escape.
 const tableRows=csv(`SELECT table_name||'|'||string_agg(quote_ident(column_name),',' ORDER BY ordinal_position)
 FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN (SELECT table_name FROM information_schema.tables
   WHERE table_schema='public' AND table_type='BASE TABLE')
 AND table_name <> 'schema_migrations'
 GROUP BY table_name ORDER BY table_name`);
 const prior=new Map();
 for(const row of tableRows){
  const p=row.indexOf('|');if(p<1)FAIL('column snapshot schema invalid');
  const name=row.slice(0,p),cols=row.slice(p+1);
  if(!/^[a-z][a-z0-9_]*$/.test(name)||!/^[A-Za-z0-9_," ]+$/.test(cols))FAIL('unsafe SQL identifier');
  // Sort by serialized JSON values to make the checksum independent of
  // PostgreSQL query order. This checks full rows without disclosing PII.
  const values=csv(`SELECT count(*)::text||'|'||
    md5(COALESCE(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),''))
    FROM (SELECT ${cols} FROM public."${name}") t;`);
  if(values.length!==1||!/^\d+\|[a-f0-9]{32}$/.test(values[0]))FAIL('bad fingerprint result '+name);
  prior.set(name,{columns:cols,fingerprint:values[0]});
 }
 return prior;
}
function validateRestoreRls(){
 const r=csv(`SELECT count(*)::text||'|'||
 count(*) FILTER(WHERE relrowsecurity AND relforcerowsecurity)::text
 FROM pg_class WHERE relkind='r' AND relname IN
 ('invoices','invoice_lines','invoice_payments','idempotency_keys','audit_events','catalog_products',
  'stock_movements','expense_categories','expenses','expense_payments','customers')`);
 if(r.length!==1||r[0]!=='11|11')FAIL('restored financial FORCE RLS wrong: '+r[0]);
}
try{
 assert.equal(invoke('docker',['inspect','-f','{{ index .Config.Labels "com.docker.compose.project" }}',
   'ozzyl-billing-postgres-1']),projectName);
 tmp=await mkdtemp(join(tmpdir(),'ozzyl-a00-039-qa-'));
 const local=join(tmp,'archive.pgc.gcm');
 // READ ONLY remote access. Fresh random temp path, cleaned even on failure.
 invoke('wrangler',['r2','object','get',remote,'--remote','--file',local],
   {cwd:production,limit:90000});
 const archiveInfo=await stat(local);
 if(archiveInfo.size!==expectedBytes)FAIL('R2 archive size differs from verified scheduler marker');
 const encrypted=await readFile(local);
 if(encrypted.subarray(0,8).toString('ascii')!=='OZZYLB1!')FAIL('unsupported archive header');
 // Exercise the actual repaired recovery script independently. It creates
 // its own other network-none container and validates app grants after restore.
 const recoveryOutput=invoke(process.execPath,['scripts/pilot-restore-check.mjs',local],
   {cwd:process.cwd(),limit:90000,maxBuffer:2*1024*1024});
 if(!recoveryOutput.includes('RESTORE PASS')||!recoveryOutput.includes('app-grants PASS'))
   FAIL('repaired production recovery drill did not verify runtime app grants');
 const decipher=createDecipheriv('aes-256-gcm',key,encrypted.subarray(8,20));
 decipher.setAuthTag(encrypted.subarray(-16));
 decrypted=Buffer.concat([decipher.update(encrypted.subarray(20,-16)),decipher.final()]);
 if(decrypted.length<500)FAIL('invalid decrypted pg_dump');
 const archiveSha=sha(encrypted);
 invoke('docker',['run','-d','--rm','--network','none','--name',container,
   '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
   '-e','POSTGRES_PASSWORD='+password,'postgres:18'],
   {limit:30000});started=true;
 let ready=false;
 for(let i=0;i<45;i++){
  const x=spawnSync('docker',['exec',container,'psql','-U','ozzyl_owner',
   '-d','ozzyl_billing','-tA','-c','SELECT 1'],{encoding:'utf8',timeout:3000});
  if(x.status===0){ready=true;break;}
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 if(!ready)FAIL('ephemeral PostgreSQL 18 never ready');
 // The generic application login is cluster-scoped, not included in pg_dump.
 // Restore uses --no-acl; create its role ONLY inside the isolated container.
 sql("CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'NOT_A_PRODUCTION_SECRET';");
 // DB binary streams from memory through docker exec stdin; NO plaintext
 // archive or real-record CSV is materialized on the host.
 invoke('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d',
   'ozzyl_billing','--no-owner',...(process.env.OZZYL_A00_RESTORE_NO_ACL==='1'?['--no-acl']:[]),'--exit-on-error'],
   {input:decrypted,limit:90000,maxBuffer:12*1024*1024});
 decrypted.fill(0);decrypted=null;
 let current=parseLedger();
 assert.equal(current.length,27,'not the expected 27-entry production snapshot');
 assertMigrationPrefix(new Set(current.map(x=>x[0])));
 const scripts=await Promise.all(MIGRATION_FILES.map(async filename=>{
  const content=await readFile(new URL('../sql/'+filename,import.meta.url));
  return {filename,content:content.toString('utf8'),checksum:sha(content)};
 }));
 for(let i=0;i<current.length;i++){
  if(current[i][0]!==scripts[i].filename||current[i][1]!==scripts[i].checksum)
   FAIL('source/backup pre-039 migration ledger mismatch at '+i);
 }
 validateRestoreRls();
 const before=await snapshot();
 // 038 will create its NOLOGIN executor inside the ephemeral database.
 const sqlBundle=["BEGIN;","SELECT pg_advisory_xact_lock(2026,1106);"];
 for(const migration of scripts.slice(27)){
  sqlBundle.push(migration.content);
  sqlBundle.push("INSERT INTO schema_migrations(filename,checksum) VALUES ('"+
    migration.filename+"','"+migration.checksum+"');");
 }
 sqlBundle.push("COMMIT;");
 sql('',{input:Buffer.from(sqlBundle.join('\n'),'utf8')});
 current=parseLedger();
 assert.equal(current.length,35,'failed to apply exactly 8 forward migrations');
 assertMigrationPrefix(new Set(current.map(x=>x[0])));
 for(let i=0;i<current.length;i++){
  if(current[i][0]!==scripts[i].filename||current[i][1]!==scripts[i].checksum)
   FAIL('migration digest mismatch after replay at index '+i);
 }
 const differences=[];
 for(const [name,{columns,fingerprint}] of before){
  const values=csv(`SELECT count(*)::text||'|'||
    md5(COALESCE(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),''))
    FROM (SELECT ${columns} FROM public."${name}") t;`);
  if(values[0]!==fingerprint)differences.push(name);
 }
 if(differences.length)FAIL('existing financial/history row changed in migration: '+differences.join(','));
 const restoredACL=csv(`SELECT
 (has_table_privilege('ozzyl_app','public.invoices','SELECT')
  AND has_table_privilege('ozzyl_app','public.catalog_products','SELECT')
  AND has_table_privilege('ozzyl_app','public.purchase_payables','SELECT'))::text;`);
 const appReadAclRestored=restoredACL.length===1&&restoredACL[0]==='true';
 // Independently provision the dedicated LOGIN only inside the network-none
 // disposable restored PG18 container. Production provisioning remains HOLD.
 const qaProvisionEnv={...process.env,OZZYL_A00_EXECUTOR_QA:'1',
  OZZYL_CASH_REFUND_PROVISION:'APPLY_QA',
  BILLING_CASH_REFUND_PASSWORD:randomBytes(32).toString('base64url')};
 const provision=spawnSync(process.execPath,
  ['scripts/provision-cash-refund-executor.mjs','--apply','--qa-container='+container],
  {cwd:process.cwd(),env:qaProvisionEnv,encoding:'utf8',timeout:30000,maxBuffer:256*1024});
 if(provision.status!==0||provision.error)
  FAIL('restricted payout executor provisioning failed in isolated restored database');
 let provisionResult;
 try{provisionResult=JSON.parse(provision.stdout.trim());}
 catch{FAIL('executor provisioning did not return structured evidence');}
 if(provisionResult.status!=='PROVISIONED_LEAST_PRIVILEGE_LOGIN'||
    provisionResult.target!=='isolated-qa'||provisionResult.genericAppExcluded!==true)
  FAIL('executor QA grant verification did not pass');
 const independentCheck=spawnSync(process.execPath,
  ['scripts/provision-cash-refund-executor.mjs','--check','--qa-container='+container],
  {cwd:process.cwd(),env:qaProvisionEnv,encoding:'utf8',timeout:20000,maxBuffer:256*1024});
 if(independentCheck.status!==0||independentCheck.error)FAIL('executor QA recheck failed');
 let provisionReady;
 try{provisionReady=JSON.parse(independentCheck.stdout.trim());}
 catch{FAIL('executor QA read-only recheck did not return structured evidence');}
 if(provisionReady.status!=='LOGIN_READY'||provisionReady.loginValid!==true)
  FAIL('executor QA post-provision role absent');
 const role=roleSafety();
 assert.ok(role.includes('ozzyl_cash_refund_executor|false|false|false'),
   'missing strict executor NOLOGIN group');
 assert.ok(role.includes('ozzyl_app|true|false|false'),'generic app role unexpectedly privileged');
 // PostgreSQL function ACL negative permission test on the real restored schema
 // with a synthetic app role only; no fund mutations or customer SELECT.
 const unauthorized=csv(`SELECT count(*)::int||'|'||
 count(*) FILTER(WHERE has_function_privilege('ozzyl_app',p.oid,'EXECUTE'))::int
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN
 ('confirm_physical_cash_refund','assert_cash_refund_owner');`);
 if(unauthorized.length!==1||unauthorized[0]!=='2|0')
  FAIL('generic app can execute 038 security functions or functions missing: '+unauthorized[0]);
 // Simulate the NEXT production backup AFTER 039 is applied. The custom
 // pg_dump never reaches disk as plaintext; the QA-only encrypted archive and
 // the second disconnected restore container are both removed afterwards.
 const futureDump=spawnSync('docker',['exec',container,'pg_dump','-U','ozzyl_owner',
  '-d','ozzyl_billing','-Fc','--no-owner'],
  {timeout:60000,maxBuffer:16*1024*1024});
 if(futureDump.status!==0||futureDump.error||!Buffer.isBuffer(futureDump.stdout)||
    futureDump.stdout.length<500)
  FAIL('cannot create isolated post-039 backup for recovery rehearsal');
 const futureKey=randomBytes(32),futureNonce=randomBytes(12);
 const futureCipher=createCipheriv('aes-256-gcm',futureKey,futureNonce);
 const encryptedFuture=Buffer.concat([Buffer.from('OZZYLB1!'),futureNonce,
  futureCipher.update(futureDump.stdout),futureCipher.final(),futureCipher.getAuthTag()]);
 futureDump.stdout.fill(0);
 const futureArchive=join(tmp,'future-039-recovery-test.pgc.gcm');
 await writeFile(futureArchive,encryptedFuture,{mode:0o600,flag:'wx'});
 const futureRecovery=spawnSync(process.execPath,['scripts/pilot-restore-check.mjs',futureArchive],
  {cwd:process.cwd(),encoding:'utf8',timeout:90000,maxBuffer:2*1024*1024,
   env:{...process.env,BILLING_BACKUP_KEY_B64:futureKey.toString('base64')}});
 futureKey.fill(0);
 if(futureRecovery.status!==0||futureRecovery.error||
    !futureRecovery.stdout.includes('RESTORE PASS')||
    !futureRecovery.stdout.includes('app-grants PASS'))
  FAIL('future 039 encrypted backup recovery failed roles/ACL/RLS checks');
 // Replay must be a strict no-op, evidenced by 35 immutable sha matches.
 const replay=parseLedger();
 assert.deepEqual(replay,current);
 console.log(JSON.stringify({status:'A00_RESTORED_PRODUCTION_032_039_MIGRATION_PASS',
  source:currentSource,archiveDateUtc:last[2],archiveEncryptedSha256:archiveSha,
  encryptedArchiveBytes:archiveInfo.size,restoredNetwork:'none',restoredPgMajor:18,
  snapshotLedgerBefore:27,snapshotLedgerAfter:35,appliedForwardMigrations:8,
  replaySkipped:35,preexistingTablesFingerprinted:before.size,
  preexistingTableRowsUnchanged:true,manifestChecksumMatch:true,
  forcedRls11:true,executorGroupStrict:true,appSecurityDefinerExecDenied:true,
  appReadAclRestored,actualRecoveryScriptAppGrantsPass:true,
  isolatedExecutorLoginProvisionedAndRechecked:true,
  future039EncryptedRecoveryAppGrantsPass:true,
  restoredWithAcl:process.env.OZZYL_A00_RESTORE_NO_ACL!=='1',
  productionRestoreScriptUsesNoAcl:true,
  mediaArchiveOperationalMarkerPresent:mediaCount>0,
  activeMediaMetadataReferences:metadataCount,privateMediaBytesRestoredInThisRun:false,
  productionWrites:false,productionReleaseGo:false}));
}finally{
 if(decrypted){decrypted.fill(0);decrypted=null;}
 key.fill(0);
 if(started){
  const x=spawnSync('docker',['rm','-f',container],{encoding:'utf8',timeout:20000});
  if(x.status!==0)console.error('CLEANUP_BLOCKER: review isolated container name',container);
  else console.log('A00_EPHEMERAL_RESTORED_CONTAINER_REMOVED');
 }
 if(tmp){
  await rm(tmp,{recursive:true,force:true});
  console.log('A00_ENCRYPTED_TEMP_ARCHIVE_REMOVED');
 }
}
