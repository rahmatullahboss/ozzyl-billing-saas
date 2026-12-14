/** REST08 immutable KOT-time recipe evidence + fail-closed canonical bill guard; NO ingredient stock writes. */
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
const oldImage='ozzyl-billing:rest07-recipe-preview-20261214',newImage='ozzyl-billing:rest08-kot-recipe-evidence-20261214';
const parent='8d5186e7790390b0404a24720a2982e62b1c2d30';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const overlay='/data/pos/ozzyl-billing-production/compose.rest08-kot-recipe-evidence-resume-20261214.yml';
const tmp='/tmp/ozzyl-rest08-'+process.pid+'.yml';
let env=process.env,base,attempted=false,step='source';
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:24e6}).trim();
const docker=(...args)=>run('docker',args,120000);
const inspect=n=>JSON.parse(docker('inspect',n))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const sha=p=>createHash('sha256').update(readFileSync(root+'/'+p)).digest('hex');
const envMap=a=>Object.fromEntries(a.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const same=(a,b,msg)=>assert.ok(isDeepStrictEqual(a,b),msg);
const ready=async(image,max=40)=>{for(let i=0;i<max;i++){try{const c=inspect('ozzyl-billing-app-1');if(c.Config.Image===image&&c.State.Health?.Status==='healthy'){const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});if(r.ok&&(await r.json()).ok)return true}}catch{}if(i+1<max)await new Promise(r=>setTimeout(r,1000))}return false};
const census=()=>sql("SELECT (SELECT count(*) FROM public.invoices)||'|'||(SELECT count(*) FROM public.medicine_reference_catalog WHERE source='BDMEDDATA')||'|'||(SELECT count(*) FROM public.restaurant_floors)||'|'||(SELECT count(*) FROM public.restaurant_tables)||'|'||(SELECT count(*) FROM public.restaurant_tickets)||'|'||(SELECT count(*) FROM public.restaurant_ticket_items)||'|'||(SELECT count(*) FROM public.pharmacy_batches)||'|'||(SELECT count(*) FROM public.hr_payroll_expense_links)");
const migration='339_restaurant_recipe_preview_mapping.sql';
const changedAllowed=[
 'src/app.ts','src/restaurant-bill-link.ts','src/restaurant-kitchen-repository.ts',
 'src/restaurant-kot-ingredient-evidence.ts','src/restaurant-recipe-repository.ts',
 'src/restaurant-recipe-sale-guard.ts','web/RestaurantTicketPanel.tsx',
 'web/kitchen-kot-canvas.ts','web/restaurant-operations.css'
];
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3,'RELEASE_MODE_INVALID');
 assert.equal(hostname(),'pcare','LOCAL_HOST_REQUIRED');
 if(phase==='apply')assert.equal(process.env.REST08_KOT_RECIPE_RELEASE,'YES','EXPLICIT_OPERATOR_RELEASE_REQUIRED');
 const source=run('git',['rev-parse','HEAD']),main=run('git',['rev-parse','origin/main']);
 assert.equal(source,main,'REVIEWED_MAIN_REQUIRED');assert.equal(run('git',['status','--porcelain']),'','DIRTY_SOURCE');
 const changes=run('git',['diff','--name-only',parent,source]).split('\n').filter(f=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(f)).sort();
 same(changes,changedAllowed.sort(),'UNRELATED_RUNTIME_CHANGE');
 step='parent';const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.Config.Image,oldImage,'LIVE_PARENT_CHANGED');
 assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent,'LIVE_PARENT_SHA_CHANGED');
 assert.equal(app.State.Health?.Status,'healthy');assert.equal(pg.State.Health?.Status,'healthy');
 assert.ok(await ready(oldImage,1));assert.equal(app.HostConfig.Privileged,false);assert.equal(app.HostConfig.ReadonlyRootfs,true);
 const old=JSON.parse(docker('image','inspect',oldImage))[0],next=JSON.parse(docker('image','inspect',newImage))[0];
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])same(next.Config[k],old.Config[k],'INHERITED_IMAGE_CONFIG_'+k);
 for(const [k,v] of Object.entries(old.Config.Labels??{}))if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'INHERITED_LABEL_DRIFT_'+k);
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],source);
 assert.equal(next.Config.Labels['org.ozzyl.rest08.kot-recipe-evidence'],'true');
 for(const f of ['dist/server/server.js','dist/server/migrate.js','dist/server/g16-authorized-expiry-worker.js']){
  assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/'+f).split(/\s+/)[0],sha(f),'SERVER_SOURCE_HASH_'+f);
 }
 assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/dist/sql/'+migration).split(/\s+/)[0],sha('sql/'+migration),'MIGRATION_IMAGE_HASH');
  assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/dist/web/index.html').split(/\s+/)[0],sha('dist/web/index.html'),'WEB_INDEX_HASH');
 step='ledger';
 const ledger=()=>sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').map(x=>x.split('|'));
 const beforeLedger=ledger();assert.equal(beforeLedger.length,325,'LIVE_SCHEMA_COUNT_DRIFT');
 assert.equal(MIGRATION_FILES.length,325,'CANDIDATE_SCHEMA_COUNT');
 assert.equal(MIGRATION_FILES.at(-1),migration,'LAST_MIGRATION_DRIFT');
 same(beforeLedger.map(x=>x[0]),MIGRATION_FILES.slice(0,325),'SCHEMA_MANIFEST_PREFIX');
 for(const [f,digest] of beforeLedger)assert.equal(sha('sql/'+f),digest,'MIGRATION_HASH_'+f);
 const before=census();assert.equal(before.split('|')[1],'32777');
 assert.equal(sql('SELECT count(*) FROM public.shop_restaurant_preferences WHERE enabled=true'),'0','PREEXISTING_RESTAURANT_OPT_IN_REVIEW_REQUIRED');
 step='backup';const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));
 assert.equal(backup.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(backup.privateMediaJoinedRestoreEvidence,true);assert.ok(Date.now()-Date.parse(backup.latestUtc)<12*3600_000);
 run(process.execPath,['scripts/storage-preflight.mjs']);
 step='compose';const live=envMap(app.Config.Env);assert.ok(!live.DATABASE_OWNER_URL);
 assert.equal(live.OZZYL_RESTAURANT_ENABLED,'true','SERVER_SHOP_GATE_NOT_ENABLED');
 assert.ok(live.AUTH_CONTROL_DATABASE_URL,'ISOLATED_CONTROL_WRITER_NOT_CONFIGURED');
 assert.equal(live.OZZYL_RESTAURANT_BILL_LINK_ENABLED,'true','REST05_LINK_REQUIRED');
 assert.equal(live.OZZYL_RESTAURANT_KITCHEN_ENABLED,'true','REST06_KITCHEN_REQUIRED');
 assert.equal(live.OZZYL_RESTAURANT_RECIPE_ENABLED,'true','REST07_RECIPE_REQUIRED');
 assert.notEqual(live.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED,'true','REST08_EVIDENCE_ALREADY_ENABLED');
 const authUrl=new URL(live.AUTH_CONTROL_DATABASE_URL),appUrl=new URL(live.DATABASE_URL);
 assert.ok(authUrl.username&&authUrl.username!==appUrl.username,'CONTROL_WRITER_MUST_BE_DISTINCT');
 process.loadEnvFile(envFile);env={...process.env};for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v}env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');assert.ok(files.length>=90&&files.every(existsSync));
 base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
 assert.equal(docker(...base,'--profile','setup','config','--hash','postgres').match(/[a-f0-9]{64}/)?.[0],pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_HASH');
 const target=phase==='apply'?overlay:tmp;
 assert.ok(!existsSync(target),'RELEASE_OVERLAY_EXISTS');writeFileSync(target,'services:\n  app:\n    image: '+newImage+'\n    environment:\n      OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED: "true"\n  migrate:\n    image: '+newImage+'\n',{flag:'wx',mode:0o600});
 const current=JSON.parse(docker(...base,'--profile','setup','config','--format','json'));
 const expected=structuredClone(current);expected.services.app.image=newImage;expected.services.migrate.image=newImage;expected.services.app.environment.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED='true';
 const cfg=JSON.parse(docker(...base,'-f',target,'--profile','setup','config','--format','json'));
 const expectedEnv={...live,OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED:'true'};
  same(cfg,expected,'UNRELATED_COMPOSE_DIFF');same({...envMap(next.Config.Env??[]),...cfg.services.app.environment},expectedEnv,'COMPOSE_ENV_DRIFT');
 if(phase==='preflight')console.log(JSON.stringify({status:'REST08_KOT_RECIPE_PREFLIGHT_PASS',source,liveParent:parent,schema:beforeLedger.length,productionChanged:false}));
 else{
  step='migrate';assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);
  same(ledger(),beforeLedger,'LEDGER_CHANGED_DURING_PREFLIGHT');
  const migrationOutput=docker(...base,'-f',target,'--profile','setup','run','--rm','--no-deps','--pull','never','migrate');
  assert.ok(migrationOutput.includes('MIGRATION_PASS'),'CANONICAL_MIGRATOR_FAILED');
  const afterLedger=ledger();same(afterLedger,beforeLedger,'MIGRATION_LEDGER_DRIFT');
  assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.restaurant_recipe_versions','SELECT')"),'t','APP_RECIPE_READ_REQUIRED');
  assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.restaurant_recipe_components','INSERT')"),'t','APP_RECIPE_INSERT_REQUIRED');
  assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.restaurant_recipe_versions','UPDATE,DELETE')"),'f','APP_RECIPE_REWRITE_FORBIDDEN');
  assert.equal(sql("SELECT has_column_privilege('ozzyl_app','public.restaurant_recipe_current','recipe_version','UPDATE')"),'t','APP_RECIPE_CAS_REQUIRED');
  assert.equal(sql('SELECT count(*) FROM public.restaurant_recipe_current'),'0','UNEXPECTED_RECIPE_PUBLICATION');
  assert.equal(census(),before,'MIGRATION_DATA_DRIFT');
  step='activate';attempted=true;
  docker(...base,'-f',target,'up','-d','--no-deps','--no-build','--pull','never','app');
  assert.ok(await ready(newImage),'APP_NOT_READY');
  const deployed=inspect('ozzyl-billing-app-1');
  same(envMap(deployed.Config.Env),expectedEnv,'LIVE_ENV_DRIFT');
  for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])
   same(deployed.HostConfig[k],app.HostConfig[k],'LIVE_HOST_DRIFT_'+k);
  same(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'LIVE_MOUNT_DRIFT');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'POSTGRES_CONTAINER_CHANGED');
  same(ledger(),afterLedger,'LEDGER_CHANGED');assert.equal(census(),before,'PROTECTED_DATA_CHANGED');
  assert.equal(sql('SELECT count(*) FROM public.shop_restaurant_preferences WHERE enabled=true'),'0','SHOP_OPT_IN_DRIFT');
  const id='44444444-4444-4444-8444-444444444444';
  const rest=await fetch('http://127.0.0.1:18788/api/shops/'+id+'/restaurant/tickets',{signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(rest.status),'ANONYMOUS_RESTAURANT_DENIAL');
  const unauthRecipe=await fetch('http://127.0.0.1:18788/api/shops/'+id+'/restaurant/recipes',{signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(unauthRecipe.status),'ANONYMOUS_RECIPE_DENIAL');
  const unauthQueue=await fetch('http://127.0.0.1:18788/api/shops/'+id+'/restaurant/kitchen-queue',{signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(unauthQueue.status),'ANONYMOUS_KITCHEN_QUEUE_DENIAL');
  const unauthBill=await fetch('http://127.0.0.1:18788/api/shops/'+id+'/bills',{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:'{}',signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(unauthBill.status),'ANONYMOUS_BILL_POST_DENIAL');
  const pharma=await fetch('http://127.0.0.1:18788/api/shops/'+id+'/pharmacy/activation-readiness',{signal:AbortSignal.timeout(6000)});
  assert.ok([401,403].includes(pharma.status),'ANONYMOUS_PHARMACY_DENIAL');
  console.log(JSON.stringify({status:'REST08_KOT_RECIPE_LIVE_VERIFIED',source,image:newImage,schema:afterLedger.length,catalogCount:32777,
   postgresUnchanged:true,environmentExact:true,anonymousRestaurantHttp:rest.status,anonymousKitchenHttp:unauthQueue.status,anonymousRecipeHttp:unauthRecipe.status,anonymousBillHttp:unauthBill.status,anonymousPharmacyHttp:pharma.status,rollbackRequired:false}));
 }
}catch(e){let rollbackHealthy=false;if(attempted&&base)try{
  docker(...base,'up','-d','--no-deps','--no-build','--pull','never','app');rollbackHealthy=await ready(oldImage);
 }catch{}
 console.error(JSON.stringify({status:'REST08_KOT_RECIPE_RELEASE_HOLD',step,attempted,rollbackHealthy,reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED',forwardMigrationMayRemain:step!=='source'&&step!=='parent'&&step!=='ledger'&&step!=='backup'&&step!=='compose'}));process.exitCode=2;
}finally{if(existsSync(tmp))unlinkSync(tmp)}
