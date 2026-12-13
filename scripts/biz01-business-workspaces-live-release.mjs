/** BIZ-01 exact-parent dynamic workspace app+SQL322 release; no feature/payment activation. */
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
const oldImage='ozzyl-billing:hr-payroll-expense-321-20261213',newImage='ozzyl-billing:biz01-business-workspaces-20261213';
const parent='0acad126d9d8e30bffcf62d81d08d9e50317d73b',migration='322_shop_restaurant_business_focus.sql';
const prod='/data/pos/ozzyl-billing-production',envFile=prod+'/.env.production',overlay=prod+'/compose.biz01-business-workspaces-20261213.yml',tmp='/tmp/ozzyl-biz01-'+process.pid+'.yml';
let env=process.env,base,attempted=false,step='source';
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:24e6}).trim();
const docker=(...args)=>run('docker',args,120000);
const inspect=n=>JSON.parse(docker('inspect',n))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const hash=f=>createHash('sha256').update(readFileSync(root+'/'+f)).digest('hex');
const envMap=a=>Object.fromEntries(a.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const same=(a,b,msg)=>assert.ok(isDeepStrictEqual(a,b),msg);
const ready=async(image,max=40)=>{for(let i=0;i<max;i++){try{const a=inspect('ozzyl-billing-app-1');if(a.Config.Image===image&&a.State.Health?.Status==='healthy'){const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4500)});if(r.status===200&&(await r.json()).ok)return true}}catch{}if(i+1<max)await new Promise(r=>setTimeout(r,1000))}return false};
const census=()=>({
 shops:sql("SELECT count(*)||'|'||md5(COALESCE(string_agg(id::text||':'||business_focus||':'||business_focus_version::text,',' ORDER BY id),'EMPTY')) FROM public.shops"),
 invoices:sql('SELECT count(*) FROM public.invoices'),
 medicines:sql("SELECT count(*) FROM public.medicine_reference_catalog WHERE source='BDMEDDATA'"),
 restaurantPreferences:sql('SELECT count(*) FROM public.shop_restaurant_preferences'),
 restaurantTickets:sql('SELECT count(*) FROM public.restaurant_tickets'),
 catalog:sql('SELECT count(*) FROM public.catalog_products'),
 expenseLinks:sql('SELECT count(*) FROM public.hr_payroll_expense_links')
});
const allowed=[
 'shared/business-focus-contract.ts','sql/'+migration,'src/app.ts','src/google-routes.ts','src/migration-manifest.ts',
 'src/retail/onboarding-routes.ts','web/AccountSettings.tsx','web/MobileAppNavigation.tsx',
 'web/RestaurantOwnerSettings.tsx','web/RestaurantWorkspace.tsx','web/i18n.tsx','web/main.tsx',
 'web/retail/BusinessCheckoutStrip.tsx','web/retail/BusinessWorkspaceHome.tsx',
 'web/retail/BusinessWorkspaceNavigation.tsx','web/retail/BusinessSetupGuide.tsx',
 'web/retail/app-location.ts','web/retail/business-setup-guidance.ts',
 'web/retail/business-workspace.css','web/retail/business-workspace.ts'
];
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3);
 assert.equal(hostname(),'pcare');
 if(phase==='apply')assert.equal(process.env.BIZ01_OPERATOR_RELEASE,'YES');
 const source=run('git',['rev-parse','HEAD']),main=run('git',['rev-parse','origin/main']);
 assert.equal(source,main,'REVIEWED_MAIN_REQUIRED');assert.equal(run('git',['status','--porcelain']),'','DIRTY_SOURCE');
 const changed=run('git',['diff','--name-only',parent,source]).split('\n').filter(x=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(x));
 same(changed.sort(),allowed.sort(),'UNRELATED_RUNTIME_CHANGE');
 step='parent';const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.Config.Image,oldImage,'LIVE_PARENT_CHANGED');
 assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent,'PARENT_SHA_CHANGED');
 assert.equal(app.State.Health?.Status,'healthy');assert.equal(pg.State.Health?.Status,'healthy');assert.ok(await ready(oldImage,1));
 assert.equal(app.HostConfig.ReadonlyRootfs,true);assert.equal(app.HostConfig.Privileged,false);
 const old=JSON.parse(docker('image','inspect',oldImage))[0],next=JSON.parse(docker('image','inspect',newImage))[0];
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])same(next.Config[k],old.Config[k],'IMAGE_INHERITANCE_'+k);
 for(const [k,v]of Object.entries(old.Config.Labels??{}))if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'LABEL_INHERITANCE_'+k);
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],source,'BUILD_REVISION');
 assert.equal(next.Config.Labels['org.ozzyl.biz01.dynamic-workspaces'],'true');
 for(const f of ['dist/server/server.js','dist/server/migrate.js','dist/server/g16-authorized-expiry-worker.js','dist/web/index.html'])
  assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/'+f).split(/\s+/)[0],hash(f),'ARTIFACT_HASH_'+f);
 assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/dist/sql/'+migration).split(/\s+/)[0],hash('sql/'+migration),'MIGRATION_IMAGE_HASH');
 step='ledger';const ledger=()=>sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').map(line=>line.split('|'));
 const beforeLedger=ledger();
 assert.equal(beforeLedger.length,307,'LIVE_SCHEMA_CHANGED');
 assert.equal(MIGRATION_FILES.length,308);assert.equal(MIGRATION_FILES.at(-1),migration);
 same(beforeLedger.map(row=>row[0]),MIGRATION_FILES.slice(0,307),'MIGRATION_PREFIX');
 for(const [file,digest]of beforeLedger)assert.equal(hash('sql/'+file),digest,'IMMUTABLE_MIGRATION_'+file);
 assert.ok(!sql("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='shops_business_focus_valid'").includes("'FASHION'"),'SCHEMA_ALREADY_EXPANDED');
 const before=census();assert.equal(before.medicines,'32777');
 step='backup';const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));
 assert.equal(backup.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(backup.privateMediaJoinedRestoreEvidence,true);assert.ok(Date.now()-Date.parse(backup.latestUtc)<12*3600000);
 run(process.execPath,['scripts/storage-preflight.mjs']);
 step='compose';const live=envMap(app.Config.Env);assert.ok(!live.DATABASE_OWNER_URL);
 process.loadEnvFile(envFile);env={...process.env};for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v}env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');assert.ok(files.length>=90&&files.every(existsSync));
 base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
 assert.equal(docker(...base,'--profile','setup','config','--hash','postgres').match(/[a-f0-9]{64}/)?.[0],pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_HASH');
 const yaml='services:\n  app:\n    image: '+newImage+'\n  migrate:\n    image: '+newImage+'\n';
 const target=phase==='apply'?overlay:tmp;assert.ok(!existsSync(target),'EXISTING_RELEASE_OVERLAY');writeFileSync(target,yaml,{flag:'wx',mode:0o600});
 const current=JSON.parse(docker(...base,'--profile','setup','config','--format','json'));
 const expected=structuredClone(current);expected.services.app.image=newImage;expected.services.migrate.image=newImage;
 const cfg=JSON.parse(docker(...base,'-f',target,'--profile','setup','config','--format','json'));
 same(cfg,expected,'UNRELATED_COMPOSE_DIFF');same({...envMap(next.Config.Env??[]),...cfg.services.app.environment},live,'COMPOSE_ENV_DRIFT');
 if(phase==='preflight')console.log(JSON.stringify({status:'BIZ01_PREFLIGHT_PASS',source,schema:beforeLedger.length,backupVerifiedAt:backup.latestUtc,productionChanged:false}));
 else{
  step='schema';assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id);assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);
  same(ledger(),beforeLedger,'LEDGER_CHANGED_DURING_PREFLIGHT');
  const out=docker(...base,'-f',target,'--profile','setup','run','--rm','--no-deps','--pull','never','migrate');assert.ok(out.includes('MIGRATION_PASS'),'CANONICAL_MIGRATION_FAILED');
  const afterLedger=ledger();same(afterLedger,[...beforeLedger,[migration,hash('sql/'+migration)]],'LEDGER_DRIFT');
  const focusCheck=sql("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.shops'::regclass AND conname='shops_business_focus_valid' AND convalidated");
  assert.ok(focusCheck.includes("'RESTAURANT'")&&focusCheck.includes("'FASHION'"),'BUSINESS_FOCUS_CONSTRAINT_MISSING');
  same(census(),before,'UNRELATED_DATA_MUTATION');
  step='app';attempted=true;
  docker(...base,'-f',target,'up','-d','--no-deps','--no-build','--pull','never','app');
  assert.ok(await ready(newImage),'NEW_APP_NOT_READY');
  const deployed=inspect('ozzyl-billing-app-1');same(envMap(deployed.Config.Env),live,'LIVE_ENV_DRIFT');
  for(const key of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])
   same(deployed.HostConfig[key],app.HostConfig[key],'HOST_DRIFT_'+key);
  same(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'MOUNT_DRIFT');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);same(ledger(),afterLedger,'LIVE_LEDGER_DRIFT');same(census(),before,'LIVE_DATA_DRIFT');
  const uid='44444444-4444-4444-8444-444444444444';
  const endpoint='http://127.0.0.1:18788/api/shops/'+uid+'/onboarding/workspace';
  const privateGet=await fetch(endpoint,{signal:AbortSignal.timeout(5500)});
  assert.ok([401,403].includes(privateGet.status),'ANONYMOUS_WORKSPACE_DENIAL');
  const privateSettings=await fetch('http://127.0.0.1:18788/api/shops/'+uid+'/onboarding/business-focus',{signal:AbortSignal.timeout(5500)});
  assert.ok([401,403].includes(privateSettings.status),'ANONYMOUS_SETTINGS_DENIAL');
  console.log(JSON.stringify({status:'BIZ01_LIVE_VERIFIED',source,image:newImage,schema:afterLedger.length,focusValues:8,catalogCount:before.medicines,postgresUnchanged:true,environmentExact:true,anonymousWorkspaceHttp:privateGet.status,anonymousSettingsHttp:privateSettings.status,rollbackRequired:false}));
 }
}catch(e){let rollbackHealthy=false;if(attempted&&base)try{docker(...base,'up','-d','--no-deps','--no-build','--pull','never','app');rollbackHealthy=await ready(oldImage)}catch{}
 console.error(JSON.stringify({status:'BIZ01_RELEASE_HOLD',step,attempted,rollbackHealthy,reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED',forwardSchemaRetained:attempted}));process.exitCode=2}
finally{if(existsSync(tmp))unlinkSync(tmp)}
