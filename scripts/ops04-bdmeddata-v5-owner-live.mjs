/** Owner-operated exact CC0 v5 activation using existing Compose migration role.
 * No credential changes, no app restart, no schema changes, no financial or stock mutations.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {CC0_OWNER_DECISION} from '../src/pharmacy/bdmeddata-cc0-owner-admission.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const stage='/data/pos/bdmeddata-staging-20261213';
const [mode,preview]=process.argv.slice(2);
const run=(cmd,args,timeout=30000,env=process.env)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:4*1024*1024}).trim();
const docker=(...args)=>run('docker',args);
const inspect=n=>JSON.parse(docker('inspect',n))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const readback=()=>JSON.parse(sql("SELECT json_build_object('total',count(*),'bdmeddata',count(*) FILTER(WHERE source='BDMEDDATA'),'unsafe',count(*) FILTER(WHERE source='BDMEDDATA' AND (source_verified OR mrp_minor IS NOT NULL OR pack_size IS NOT NULL OR registration_no IS NOT NULL)),'other',count(*) FILTER(WHERE source<>'BDMEDDATA')) FROM public.medicine_reference_catalog"));
try{
 assert.ok(['--preview','--apply'].includes(mode)&&process.argv.length===(mode==='--apply'?4:3),'INVALID_MODE');
 assert.equal(process.env.OZZYL_BDMEDDATA_CC0_OWNER_APPROVED,'yes','OWNER_APPROVAL_REQUIRED');
 if(mode==='--apply')assert.match(preview,/^[a-f0-9]{64}$/);
 const head=run('git',['rev-parse','HEAD']);assert.equal(head,run('git',['rev-parse','origin/main']),'REVIEWED_MAIN_REQUIRED');
 assert.equal(run('git',['status','--porcelain']),'','CLEAN_SOURCE_REQUIRED');
 const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.State.Health?.Status,'healthy');assert.equal(pg.State.Health?.Status,'healthy');
 assert.equal(pg.Config.Labels['com.docker.compose.project'],'ozzyl-billing');
 assert.equal(sql("SELECT current_database()||'|'||current_user"),'ozzyl_billing|ozzyl_owner');
 assert.equal(sql("SELECT count(*) FROM schema_migrations WHERE filename='316_bdmeddata_reference_source.sql'"),'1');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.medicine_reference_catalog','INSERT') OR has_table_privilege('ozzyl_app','public.medicine_reference_catalog','UPDATE') OR has_table_privilege('ozzyl_app','public.medicine_reference_catalog','DELETE')"),'f');
 assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false');
 const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));
 assert.equal(backup.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(backup.privateMediaJoinedRestoreEvidence,true);
 assert.ok(Date.now()-Date.parse(backup.latestUtc)<12*3600_000,'BACKUP_STALE');
 run(process.execPath,['scripts/storage-preflight.mjs']);
 const before=readback();assert.equal(before.unsafe,0);
 const envFile='/data/pos/ozzyl-billing-production/.env.production';
 process.loadEnvFile(envFile);
 const liveEnv=Object.fromEntries(app.Config.Env.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
 const env={...process.env};
 for(const [k,v]of Object.entries(liveEnv)){env[k]=v;env['BILLING_'+k]=v;}
 env.BILLING_PUBLIC_ORIGIN=liveEnv.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
 assert.ok(files.length>=90&&files.every(existsSync),'COMPOSE_LINEAGE_MISSING');
 const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),'--profile','setup'];
 const pgHash=run('docker',[...base,'config','--hash','postgres'],60000,env).match(/[a-f0-9]{64}/)?.[0];
 assert.equal(pgHash,pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_HASH_MISMATCH');
 // Existing owner migration service supplies its own scoped DB environment. Mount only reviewed code and exact dataset read-only.
 const invoke=(m,h)=>{
  const args=[...base,'run','--rm','--no-deps','--pull','never','-T',
   '-e','OZZYL_BDMEDDATA_CC0_OWNER_APPROVED=yes','-e','OZZYL_BDMEDDATA_CC0_OWNER_DECISION='+CC0_OWNER_DECISION,
   '-v',root+'/scripts/import-bdmeddata-v5-owner-cc0.mjs:/app/ops04/scripts/import-bdmeddata-v5-owner-cc0.mjs:ro',
   '-v',root+'/src/pharmacy:/app/ops04/src/pharmacy:ro',
   '-v',stage+'/v5-candidates.ndjson:/app/ops04/v5-candidates.ndjson:ro',
   '-v',stage+'/kaggle-v5-metadata.json:/app/ops04/kaggle-v5-metadata.json:ro',
   '--entrypoint','node','migrate','/app/ops04/scripts/import-bdmeddata-v5-owner-cc0.mjs','/app/ops04/v5-candidates.ndjson','/app/ops04/kaggle-v5-metadata.json',m,...(h?[h]:[])];
  const r=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:90000,maxBuffer:1024*1024});
  if(r.status!==0)throw Error('IMPORT_CHILD_FAILED_'+(String(r.stderr??'').match(/BDMEDDATA_CC0_IMPORT_BLOCKED ([A-Z0-9_]+)/)?.[1]??'COMPOSE'));
  return JSON.parse(r.stdout.trim());
 };
 const first=invoke('--preview');assert.equal(first.applied,false);assert.deepEqual(readback(),before,'CATALOG_CHANGED_DURING_PREVIEW');
 if(mode==='--preview')console.log(JSON.stringify({status:'LIVE_CC0_PREVIEW_PASS',head,before,preview:first,productionChanged:false}));
 else{
  assert.equal(first.previewSha,preview,'LIVE_PREVIEW_CHANGED');assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CHANGED');
  const applied=invoke('--apply',preview),after=readback();
  assert.equal(applied.applied,true);assert.equal(after.bdmeddata,before.bdmeddata+(applied.counts.insert??0));assert.equal(after.unsafe,0);assert.equal(after.other,before.other);
  const replay=invoke('--preview');assert.equal(replay.counts.insert??0,0);assert.equal(replay.counts.existing,after.bdmeddata);
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id);
  const readiness=JSON.parse(run('curl',['-fsS','http://127.0.0.1:18788/api/ready']));assert.equal(readiness.ok,true);
  const receipt={status:'BDMEDDATA_V5_LIVE_REFERENCE_IMPORTED',head,appImage:app.Config.Image,before,after,applied,replay,readiness,pharmacyActivated:false,backupVerifiedAt:backup.latestUtc};
  writeFileSync(stage+'/production-cc0-import-receipt.json',JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(receipt));
 }
}catch(e){console.error('LIVE_CC0_OPERATION_BLOCKED',/^[A-Z0-9_]+$/.test(e.message)?e.message:'VERIFY_OR_OPERATOR_ERROR');process.exitCode=1}
