/** Guarded GL05AT-RS read-only refund evidence app release; never a finance writer. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {hostname} from 'node:os';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
import {qualifiesPairedBackupRestore} from './a00-v1-backup-release-policy.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),phase=process.argv[2];
const oldImage='ozzyl-billing:gl05an-tax-receivable-readonly-20261214',
 newImage='ozzyl-billing:gl05at-rs-refund-evidence-readonly-20261215',
 parent='044ca86f62201fd95d320dc31180c2ddcc50cbb3';
const envFile='/data/pos/ozzyl-billing-production/.env.production',
 overlay='/data/pos/ozzyl-billing-production/compose.gl05at-rs-refund-evidence-readonly-20261215.yml',
 tmp='/tmp/ozzyl-gl05at-rs-'+process.pid+'.yml';
const allowed=[
 'sql/candidates/gl05as_partial_original_tax_private_UNNUMBERED.sql',
 'sql/candidates/gl05at_tx_private_partial_credit_bundle_UNNUMBERED.sql',
 'src/retail/gl-partial-original-tax-proof.ts',
 'src/retail/gl-partial-refund-settlement-triage.ts',
 'src/retail/gl-partial-return-credit-replay.ts',
 'src/retail/gl-partial-return-credit-source-sql.ts',
 'src/retail/gl-partial-return-private-bundle.ts',
 'src/retail/gl-return-cash-shift-close-source.ts',
 'src/retail/gl-return-cogs-source.ts',
 'web/retail/GLReturnCogsSourceReview.tsx'
].sort();
let env=process.env,base,attempted=false,step='source';
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',
 stdio:['ignore','pipe','pipe'],timeout,maxBuffer:24e6}).trim();
const docker=(...args)=>run('docker',args,120000);
const inspect=name=>JSON.parse(docker('inspect',name))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const hash=p=>createHash('sha256').update(readFileSync(root+'/'+p)).digest('hex');
const envMap=a=>Object.fromEntries(a.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const same=(a,b,msg)=>assert.ok(isDeepStrictEqual(a,b),msg);
const ready=async(img,max=40)=>{
 for(let i=0;i<max;i++){try{
  const c=inspect('ozzyl-billing-app-1');
  if(c.Config.Image===img&&c.State.Health?.Status==='healthy'){
   const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});
   if(r.ok&&(await r.json()).ok)return true;
  }
 }catch{}
 if(i+1<max)await new Promise(r=>setTimeout(r,1000));
 }return false;
};
const ledger=()=>sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').map(x=>x.split('|'));
const census=()=>sql("SELECT (SELECT count(*) FROM public.gl_journal_entries)||'|'||"+
 "(SELECT count(*) FROM public.gl_journal_source_audit)||'|'||"+
 "(SELECT count(*) FROM public.stock_movements)||'|'||"+
 "(SELECT count(*) FROM public.invoices)||'|'||"+
 "(SELECT count(*) FROM public.refund_records)||'|'||"+
 "(SELECT count(*) FROM public.invoice_order_partial_returns)||'|'||"+
 "(SELECT count(*) FROM public.restaurant_kitchen_dispatches)||'|'||"+
 "(SELECT count(*) FROM public.hr_payroll_expense_links)");
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3,'INVALID_MODE');
 assert.equal(hostname(),'pcare','WRONG_HOST');
 if(phase==='apply')assert.equal(process.env.GL05ATRS_OPERATOR_RELEASE,'YES','APPROVAL_FLAG_REQUIRED');
 const src=run('git',['rev-parse','HEAD']),main=run('git',['rev-parse','origin/main']);
 if(phase==='apply')assert.equal(src,main,'SOURCE_NOT_MAIN');
 else assert.equal(run('git',['merge-base','HEAD','origin/main']),main,'MAIN_NOT_ANCESTOR');
 assert.equal(run('git',['status','--porcelain']),'','DIRTY_RELEASE_SOURCE');
 const delta=run('git',['diff','--name-only',parent,src]).split('\n')
  .filter(f=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(f)).sort();
 same(delta,allowed,'UNRELATED_RUNTIME_CHANGE');
 step='parent';
 const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.Config.Image,oldImage,'LIVE_PARENT_IMAGE_CHANGED');
 assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent,'LIVE_PARENT_SHA_CHANGED');
 assert.equal(app.State.Health?.Status,'healthy','APP_NOT_HEALTHY');
 assert.equal(pg.State.Health?.Status,'healthy','PG_NOT_HEALTHY');
 assert.ok(await ready(oldImage,1),'LIVE_PARENT_NOT_READY');
 assert.equal(app.HostConfig.Privileged,false);assert.equal(app.HostConfig.ReadonlyRootfs,true);
 const old=JSON.parse(docker('image','inspect',oldImage))[0],
  next=JSON.parse(docker('image','inspect',newImage))[0];
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])
  same(next.Config[k],old.Config[k],'IMAGE_CONFIG_DRIFT_'+k);
 for(const [k,v]of Object.entries(old.Config.Labels??{}))
  if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'IMAGE_LABEL_DRIFT_'+k);
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],src,'IMAGE_SOURCE_SHA');
 assert.equal(next.Config.Labels['org.ozzyl.gl05at.rs.readonly'],'true','GL05AN_READONLY_SOURCE_LABEL_REQUIRED');
 for(const f of ['dist/server/server.js','dist/server/migrate.js',
  'dist/server/g16-authorized-expiry-worker.js','dist/web/index.html'])
  assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',
   newImage,'/app/'+f).split(/\s+/)[0],hash(f),'ARTIFACT_HASH_'+f);
 step='ledger';
 const before=ledger();
 assert.equal(before.length,328,'SCHEMA_COUNT_CHANGED');
 assert.equal(MIGRATION_FILES.length,328,'SOURCE_SCHEMA_COUNT_CHANGED');
 same(before.map(x=>x[0]),MIGRATION_FILES,'SCHEMA_NAMES_CHANGED');
 for(const [f,h]of before)assert.equal(hash('sql/'+f),h,'SCHEMA_CHECKSUM_DRIFT_'+f);
 assert.equal(sql("SELECT has_any_column_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f','APP_JOURNAL_INSERT');
 const previousCount=census();
 step='backup';
 const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));
 // Reuse the canonical scheduled daily encrypted DB+media R2 restore policy.
 // A rolling 12h limit incorrectly requires redundant manual backups in the
 // second half of the configured 24h cron interval.
 assert.ok(qualifiesPairedBackupRestore(backup),'DAILY_PAIRED_BACKUP_RESTORE_REQUIRED');
 step='storage';
 try{run(process.execPath,['scripts/storage-preflight.mjs']);}
 catch{throw Error('STORAGE_PREFLIGHT_FAILED');}
 step='compose';
 const live=envMap(app.Config.Env);
 assert.ok(!live.DATABASE_OWNER_URL,'APP_OWNER_CREDENTIAL_FORBIDDEN');
 assert.equal(live.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED,'true','REST08_FLAG_REQUIRED');
 process.loadEnvFile(envFile);env={...process.env};
 for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v}
 env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
 assert.ok(files.length>=90&&files.every(existsSync),'CONFIG_FILES_MISSING');
 base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
 assert.equal(docker(...base,'--profile','setup','config','--hash','postgres').match(/[a-f0-9]{64}/)?.[0],
  pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_CONFIG_DRIFT');
 const target=phase==='apply'?overlay:tmp;
 assert.ok(!existsSync(target),'OVERLAY_ALREADY_EXISTS');
 writeFileSync(target,'services:\n  app:\n    image: '+newImage+'\n',{flag:'wx',mode:0o600});
 const current=JSON.parse(docker(...base,'--profile','setup','config','--format','json'));
 const expected=structuredClone(current);expected.services.app.image=newImage;
 const cfg=JSON.parse(docker(...base,'-f',target,'--profile','setup','config','--format','json'));
 same(cfg,expected,'UNRELATED_COMPOSE_DIFF');
 same({...envMap(next.Config.Env??[]),...cfg.services.app.environment},live,'COMPOSE_ENV_DRIFT');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'GL05AT_RS_PREFLIGHT_PASS',source:src,schema:before.length,productionChanged:false}));
 }else{
  step='activate';
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'CONCURRENT_APP_CHANGE');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'CONCURRENT_PG_CHANGE');
  same(ledger(),before,'SCHEMA_CONCURRENT_CHANGE');
  attempted=true;
  docker(...base,'-f',target,'up','-d','--no-deps','--no-build','--pull','never','app');
  assert.ok(await ready(newImage),'APP_UNHEALTHY');
  const deployed=inspect('ozzyl-billing-app-1');
  same(envMap(deployed.Config.Env),live,'LIVE_ENV_CHANGED');
  for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt',
   'RestartPolicy','PortBindings','NetworkMode','Tmpfs'])
   same(deployed.HostConfig[k],app.HostConfig[k],'HOST_DRIFT_'+k);
  same(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),
   app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'MOUNT_DRIFT');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CONTAINER_CHANGED');
  same(ledger(),before,'SCHEMA_CHANGED');
  same(census(),previousCount,'MERCHANT_FINANCIAL_OR_STOCK_COUNTS_CHANGED');
  assert.equal(sql("SELECT has_any_column_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f','JOURNAL_DML_ENABLED');
  const shop='44444444-4444-4444-8444-444444444444',id='55555555-5555-4555-8555-555555555555';
  const ret=await fetch('http://127.0.0.1:18788/api/shops/'+shop+'/accounting/return-cogs-source/'+id,
   {signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(ret.status),'ANONYMOUS_OWNER_RETURN_READ');
  const rest=await fetch('http://127.0.0.1:18788/api/shops/'+shop+'/restaurant/tickets',
   {signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(rest.status),'ANONYMOUS_RESTAURANT_READ');
  console.log(JSON.stringify({status:'GL05AT_RS_LIVE_VERIFIED',source:src,image:newImage,
   schema:before.length,postgresUnchanged:true,envExact:true,
   financialRowsUnchanged:true,anonymousReturnHttp:ret.status,
   anonymousRestaurantHttp:rest.status,automaticPosting:false,rollbackRequired:false}));
 }
}catch(e){
 let rollbackHealthy=false;
 if(attempted&&base)try{docker(...base,'up','-d','--no-deps','--no-build','--pull','never','app');rollbackHealthy=await ready(oldImage)}catch{}
 console.error(JSON.stringify({status:'GL05AT_RS_RELEASE_HOLD',step,attempted,rollbackHealthy,
  reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED'}));process.exitCode=2;
}finally{if(existsSync(tmp))unlinkSync(tmp)}
