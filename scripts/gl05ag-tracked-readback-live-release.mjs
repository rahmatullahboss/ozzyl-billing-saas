/** GL05AG: SQL340 narrow tracked original journal receipt readback; NO posting writer. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {hostname} from 'node:os';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),phase=process.argv[2];
const oldImage='ozzyl-billing:gl05af-partial-document-cost-20261214',
 newImage='ozzyl-billing:gl05ag-tracked-readback-20261214',
 parent='6b80e8c6a0827dc00b384f3192cc0f8325594435',
 migration='340_gl_tracked_original_journal_readback.sql';
const envFile='/data/pos/ozzyl-billing-production/.env.production',
 overlay='/data/pos/ozzyl-billing-production/compose.gl05ag-tracked-readback-20261214.yml',
 tmp='/tmp/ozzyl-gl05ag-'+process.pid+'.yml';
let env=process.env,base,attempted=false,step='source';
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{
 cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:24e6}).trim();
const docker=(...args)=>run('docker',args,120000);
const inspect=n=>JSON.parse(docker('inspect',n))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const sha=p=>createHash('sha256').update(readFileSync(root+'/'+p)).digest('hex');
const envMap=a=>Object.fromEntries(a.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const same=(a,b,msg)=>assert.ok(isDeepStrictEqual(a,b),msg);
const ready=async(image,max=40)=>{
 for(let i=0;i<max;i++){try{
  const c=inspect('ozzyl-billing-app-1');
  if(c.Config.Image===image&&c.State.Health?.Status==='healthy'){
   const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});
   if(r.ok&&(await r.json()).ok)return true;
  }
 }catch{}
 if(i+1<max)await new Promise(r=>setTimeout(r,1000));
 }return false;
};
const ledger=()=>sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename')
 .split('\n').map(x=>x.split('|'));
const census=()=>sql("SELECT (SELECT count(*) FROM public.gl_journal_entries)||'|'||"+
 "(SELECT count(*) FROM public.gl_journal_source_audit)||'|'||"+
 "(SELECT count(*) FROM public.stock_movements)||'|'||"+
 "(SELECT count(*) FROM public.invoices)||'|'||"+
 "(SELECT count(*) FROM public.refund_records)||'|'||"+
 "(SELECT count(*) FROM public.invoice_order_partial_returns)||'|'||"+
 "(SELECT count(*) FROM public.restaurant_kitchen_dispatches)||'|'||"+
 "(SELECT count(*) FROM public.hr_payroll_expense_links)");
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3,'RELEASE_MODE_INVALID');
 assert.equal(hostname(),'pcare','LOCAL_HOST_REQUIRED');
 if(phase==='apply')assert.equal(process.env.GL05AG_OPERATOR_RELEASE,'YES','EXPLICIT_RELEASE_REQUIRED');
 const source=run('git',['rev-parse','HEAD']),main=run('git',['rev-parse','origin/main']);
 if(phase==='apply')assert.equal(source,main,'EXACT_MAIN_REQUIRED');
 else assert.equal(run('git',['merge-base','HEAD','origin/main']),main,'MAIN_ANCESTOR_REQUIRED');
 assert.equal(run('git',['status','--porcelain']),'','DIRTY_SOURCE');
 const delta=run('git',['diff','--name-only',parent,source]).split('\n')
  .filter(f=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(f)).sort();
 same(delta,['sql/'+migration,'src/migration-manifest.ts'],'RUNTIME_CHANGE_NOT_REVIEWED');
 step='parent';
 const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.Config.Image,oldImage,'LIVE_PARENT_IMAGE_CHANGED');
 assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent,'LIVE_PARENT_SHA_CHANGED');
 assert.equal(app.State.Health?.Status,'healthy','LIVE_APP_UNHEALTHY');
 assert.equal(pg.State.Health?.Status,'healthy','LIVE_PG_UNHEALTHY');
 assert.ok(await ready(oldImage,1),'LIVE_PARENT_NOT_READY');
 assert.equal(app.HostConfig.Privileged,false,'APP_PRIVILEGED');
 assert.equal(app.HostConfig.ReadonlyRootfs,true,'APP_ROOT_NOT_READONLY');
 const old=JSON.parse(docker('image','inspect',oldImage))[0],
  next=JSON.parse(docker('image','inspect',newImage))[0];
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])
  same(next.Config[k],old.Config[k],'IMAGE_CONFIG_'+k);
 for(const [k,v]of Object.entries(old.Config.Labels??{}))
  if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'IMAGE_LABEL_DRIFT_'+k);
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],source,'IMAGE_SOURCE_MISMATCH');
 assert.equal(next.Config.Labels['org.ozzyl.gl05ag.tracked-readback'],'true','READBACK_IMAGE_LABEL_MISSING');
 for(const f of ['dist/server/server.js','dist/server/migrate.js',
  'dist/server/g16-authorized-expiry-worker.js','dist/web/index.html'])
  assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',
   newImage,'/app/'+f).split(/\s+/)[0],sha(f),'IMAGE_ARTIFACT_HASH_'+f);
 assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',
  newImage,'/app/dist/sql/'+migration).split(/\s+/)[0],
  sha('sql/'+migration),'IMAGE_MIGRATION_HASH');
 step='ledger';
 const before=ledger();assert.equal(before.length,325,'LIVE_SCHEMA_COUNT_DRIFT');
 assert.equal(MIGRATION_FILES.length,326,'SOURCE_SCHEMA_COUNT_DRIFT');
 assert.equal(MIGRATION_FILES.at(-1),migration,'MANIFEST_TAIL_DRIFT');
 same(before.map(x=>x[0]),MIGRATION_FILES.slice(0,325),'MIGRATION_NAMES_DRIFT');
 for(const [f,h]of before)assert.equal(sha('sql/'+f),h,'MIGRATION_SHA_DRIFT_'+f);
 assert.equal(sql("SELECT to_regprocedure('public.g17_tracked_original_journal_readback(uuid,uuid)') IS NULL"),'t','ALREADY_INSTALLED');
 assert.equal(sql("SELECT has_any_column_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f','JOURNAL_DML_ALREADY_ALLOWED');
 const oldCounts=census();
 step='backup';
 const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));
 assert.equal(backup.status,'FRESH_DB_MEDIA_RESTORE_MARKER','BACKUP_NOT_VERIFIED');
 assert.ok(backup.privateMediaJoinedRestoreEvidence===true&&
  Date.now()-Date.parse(backup.latestUtc)<12*3600000,'BACKUP_OVER_12H_OR_MEDIA_MISSING');
 run(process.execPath,['scripts/storage-preflight.mjs']);
 step='compose';
 const live=envMap(app.Config.Env);
 assert.ok(!live.DATABASE_OWNER_URL,'APP_OWNER_DB_URL_FORBIDDEN');
 assert.equal(live.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED,'true','REST08_FLAG_DRIFT');
 process.loadEnvFile(envFile);env={...process.env};
 for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v}
 env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
 assert.ok(files.length>=90&&files.every(existsSync),'CONFIG_FILES_INVALID');
 base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
 assert.equal(docker(...base,'--profile','setup','config','--hash','postgres').match(/[a-f0-9]{64}/)?.[0],
  pg.Config.Labels['com.docker.compose.config-hash'],'PG_COMPOSE_DRIFT');
 const target=phase==='apply'?overlay:tmp;
 assert.ok(!existsSync(target),'TARGET_OVERLAY_EXISTS');
 writeFileSync(target,'services:\n  app:\n    image: '+newImage+'\n  migrate:\n    image: '+newImage+'\n',{flag:'wx',mode:0o600});
 const current=JSON.parse(docker(...base,'--profile','setup','config','--format','json'));
 const expected=structuredClone(current);
 expected.services.app.image=newImage;expected.services.migrate.image=newImage;
 const cfg=JSON.parse(docker(...base,'-f',target,'--profile','setup','config','--format','json'));
 same(cfg,expected,'UNRELATED_COMPOSE_DIFF');
 same({...envMap(next.Config.Env??[]),...cfg.services.app.environment},live,'COMPOSE_ENV_CHANGED');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'GL05AG_PREFLIGHT_PASS',source,schema:before.length,
   productionChanged:false,postingEnabled:false}));
 }else{
  step='migrate';
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'CONCURRENT_APP_CHANGE');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'CONCURRENT_PG_CHANGE');
  same(ledger(),before,'CONCURRENT_MIGRATION_CHANGE');
  const out=docker(...base,'-f',target,'--profile','setup','run','--rm','--no-deps','--pull','never','migrate');
  assert.ok(out.includes('MIGRATION_PASS'),'MIGRATION_FAILED');
  const after=ledger();same(after,[...before,[migration,sha('sql/'+migration)]],'SCHEMA_HISTORY_CHANGED');
  assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_tracked_original_journal_readback(uuid,uuid)','EXECUTE'),has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT'),has_any_column_privilege('ozzyl_app','public.gl_journal_entries','INSERT'),(SELECT prosecdef AND provolatile='s' FROM pg_proc WHERE oid='public.g17_tracked_original_journal_readback(uuid,uuid)'::regprocedure)"),
   't|f|f|t','READBACK_ACL_DENIED');
  same(census(),oldCounts,'FINANCIAL_ROWS_CHANGED_BY_MIGRATION');
  step='activate';attempted=true;
  docker(...base,'-f',target,'up','-d','--no-deps','--no-build','--pull','never','app');
  assert.ok(await ready(newImage),'APP_NOT_READY');
  const deployed=inspect('ozzyl-billing-app-1');
  same(envMap(deployed.Config.Env),live,'LIVE_ENV_DRIFT');
  for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])
   same(deployed.HostConfig[k],app.HostConfig[k],'HOST_DRIFT_'+k);
  same(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),
   app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'MOUNT_DRIFT');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_REPLACED');
  same(ledger(),after,'SCHEMA_CHANGED');
  same(census(),oldCounts,'FINANCIAL_ROWS_CHANGED');
  const shop='44444444-4444-4444-8444-444444444444',id='55555555-5555-4555-8555-555555555555';
  const ret=await fetch('http://127.0.0.1:18788/api/shops/'+shop+'/accounting/return-cogs-source/'+id,
   {signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(ret.status),'UNAUTHORIZED_RETURN_READ');
  const rest=await fetch('http://127.0.0.1:18788/api/shops/'+shop+'/restaurant/tickets',
   {signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(rest.status),'UNAUTHORIZED_RESTAURANT_READ');
  console.log(JSON.stringify({status:'GL05AG_LIVE_VERIFIED',source,image:newImage,schema:after.length,
   postgresUnchanged:true,environmentExact:true,financialRowsUnchanged:true,
   anonymousReturnHttp:ret.status,anonymousRestaurantHttp:rest.status,
   trackedOriginalPostingInstalled:false,automaticPosting:false,rollbackRequired:false}));
 }
}catch(e){
 let rollbackHealthy=false;
 if(attempted&&base)try{
  docker(...base,'up','-d','--no-deps','--no-build','--pull','never','app');rollbackHealthy=await ready(oldImage);
 }catch{}
 console.error(JSON.stringify({status:'GL05AG_RELEASE_HOLD',step,attempted,rollbackHealthy,
  reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED'}));process.exitCode=2;
}finally{if(existsSync(tmp))unlinkSync(tmp)}
