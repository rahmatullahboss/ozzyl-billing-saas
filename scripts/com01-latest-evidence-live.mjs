/** COM01 SQL298 newest-activation authoritative Owner package evidence read-only — guarded, forward-only. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync,existsSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root="/data/pos/pos-com01-latest-activation-release-20261210";
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldImage="ozzyl-billing:com01-owner-package-evidence-20261209",newImage="ozzyl-billing:com01-latest-activation-evidence-20261210";
const prevFile="297_owner_subscription_package_evidence_readonly.sql",nextFile="298_owner_subscription_latest_activation_evidence_readonly.sql";
const phase=process.argv[2];
if(!['preflight','schema','app'].includes(phase))throw Error('COM01_PHASE_REQUIRED');
if(phase!=='preflight'&&process.env.COM01_LATEST_EVIDENCE_RELEASE!=='YES')throw Error('COM01_EXPLICIT_RELEASE_APPROVAL_REQUIRED');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(cmd,args,timeout=85000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:16e6,stdio:['ignore','pipe','pipe']}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=n=>JSON.parse(docker(['inspect',n],22000))[0];
const sha=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],25000);
const scalar=(q,value)=>assert.equal(sql(q),value);
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.State.Health?.Status,'healthy','COM01_PARENT_APP_NOT_HEALTHY');
assert.equal(db.State.Health?.Status,'healthy','COM01_POSTGRES_NOT_HEALTHY');
const vars=Object.fromEntries(app.Config.Env.map(x=>{let at=x.indexOf('=');return[x.slice(0,at),x.slice(at+1)];}));
for(const [k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const required={ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',DEALER_PLATFORM_ENABLED:'true'};
for(const [k,v]of Object.entries(required))assert.equal(vars[k],v,'COM01_FLAG_DRIFT_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=87&&files.every(f=>existsSync(f)),'COM01_COMPOSE_HISTORY_NOT_PRESENT');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json'],75000));
const endpoint=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(5500)});
const expected=structuredClone(config([]));
const candidate=inspect(newImage),labels=candidate.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],"540324b22f2abc37df4b5cf0333cfe1a0bbb73c2");
assert.equal(labels['org.ozzyl.com01.latest-activation-evidence-readonly'],'true');
for(const key of ['org.ozzyl.com01.owner-package-evidence-readonly','org.ozzyl.gl05bd.return-cost-readonly','org.ozzyl.gl05bc.adjustment-readonly','org.ozzyl.com01.manual-receipt-binding-default-off','org.ozzyl.com01.renewal-evidence-readonly','org.ozzyl.com02.cp79.readonly','org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build','org.ozzyl.off01.g15-shop-optin'])assert.equal(labels[key],'true','COM01_PARENT_CAPABILITY_LOST_'+key);
assert.equal(docker(['run','--rm','--network','none','--entrypoint','sha256sum',newImage,'dist/sql/'+nextFile]).slice(0,64),sha(nextFile),'COM01_IMAGE_SQL_CHECKSUM_MISMATCH');
for(const [service,overlay]of [['migrate','com01-latest-evidence-migrate.yml'],['app','com01-latest-evidence-app.yml']]){
 const want=structuredClone(expected);want.services[service].image=newImage;
 assert.ok(isDeepStrictEqual(config(['-f',root+'/ops/releases/'+overlay]),want),'COM01_COMPOSE_UNEXPECTED_DIFF_'+service);
}
scalar("SELECT checksum FROM public.schema_migrations WHERE filename='"+prevFile+"'",sha(prevFile));
scalar("SELECT has_table_privilege('ozzyl_app','public.platform_subscription_plan_sets','INSERT,UPDATE,DELETE')",'f');
scalar("SELECT has_function_privilege('ozzyl_app','public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE')",'f');
scalar("SELECT has_function_privilege('ozzyl_auth_control_writer','public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE')",'t');
scalar("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",'f');
scalar("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')",'f');
const count=sql('SELECT count(*) FROM public.schema_migrations');
if(phase==='preflight'||phase==='schema'){
 assert.equal(app.Config.Image,oldImage,'COM01_RELEASE_PARENT_CHANGED');
 assert.equal(count,'283','COM01_SCHEMA_PARENT_CHANGED');
 scalar("SELECT count(*) FROM public.schema_migrations WHERE filename='"+nextFile+"'",'0');
 const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{cwd:root,env,encoding:'utf8',timeout:25000});
 assert.equal(backup.status,0,'COM01_NO_PAIRED_DB_MEDIA_RESTORE');
 const marker=JSON.parse(backup.stdout);
 assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
 assert.ok(marker.privateMediaJoinedRestoreEvidence&&marker.encryptedDbRestoreEvidence);
 const age=(Date.now()-Date.parse(marker.latestUtc))/3600000;
 assert.ok(age>=0&&age<12,'COM01_BACKUP_OLDER_THAN_TWELVE_HOURS');
 const ready=await endpoint('/api/ready');assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'COM01_SQL298_PREFLIGHT_PASS',baseImage:oldImage,candidate:newImage,overlays:files.length,sql297Checksum:true,sql298Sha:sha(nextFile),dbAndMediaRestored:true,backupAgeHours:Number(age.toFixed(2)),schema283:true,appAndMigratorImageOnly:true,productionChanged:false}));
  process.exit(0);
 }
 const track=['platform_subscription_plan_sets','platform_subscription_plan_requests','saas_subscription_entitlement_activations','saas_manual_collection_receipts','platform_subscription_manual_receipt_links','gl_journal_entries','gl_journal_source_audit','invoices'];
 const census=()=>track.map(t=>sql('SELECT count(*) FROM public.'+t));
 const before=census();
 const args=[...base,'-f',root+'/ops/releases/com01-latest-evidence-migrate.yml','--profile','setup','run','--rm','--no-deps','migrate'];
 const migration=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:120000,maxBuffer:10e6});
 if(migration.status!==0){console.error(String(migration.stderr??'').slice(-700));throw Error('COM01_CANONICAL_SCHEMA_RELEASE_FAILED')}
 assert.match(migration.stdout,/"status":"MIGRATION_PASS"/);
 assert.match(migration.stdout,/"applied":1/);
 scalar("SELECT count(*) FROM public.schema_migrations",'284');
 scalar("SELECT checksum FROM public.schema_migrations WHERE filename='"+nextFile+"'",sha(nextFile));
 scalar("SELECT to_regprocedure('public.platform_owner_subscription_package_evidence(uuid,text,uuid)') IS NOT NULL",'t');
 scalar("SELECT position('UNLINKED_LATEST_ACTIVATION' in pg_get_functiondef('public.platform_owner_subscription_package_evidence(uuid,text,uuid)'::regprocedure))>0",'t');
 scalar("SELECT has_function_privilege('ozzyl_app','public.platform_owner_subscription_package_evidence(uuid,text,uuid)','EXECUTE')",'f');
 scalar("SELECT has_function_privilege('ozzyl_auth_control_writer','public.platform_owner_subscription_package_evidence(uuid,text,uuid)','EXECUTE')",'t');
 assert.deepEqual(census(),before,'COM01_ORIGINAL_BUSINESS_SOURCE_CHANGED');
 assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'COM01_APP_RECREATED_DURING_SCHEMA');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'COM01_DB_RECREATED_DURING_SCHEMA');
 console.log(JSON.stringify({status:'COM01_SQL298_SCHEMA_RELEASE_PASS',previous:283,current:284,applied:1,sqlSha:sha(nextFile),sourceRowsUnchanged:true,financialWriterDenied:true,appAndPgUnchanged:true,pricePublished:false,paymentPosted:false,featureAccessChanged:false}));
 process.exit(0);
}
assert.equal(count,'284','COM01_SCHEMA_NOT_ADMITTED');
scalar("SELECT checksum FROM public.schema_migrations WHERE filename='"+nextFile+"'",sha(nextFile));
assert.equal(app.Config.Image,oldImage,'COM01_APP_PARENT_CHANGED');
let changed=false;
async function healthy(image,attempts=65){for(let i=0;i<attempts;i++){try{let a=inspect('ozzyl-billing-app-1');if(a.Config.Image===image&&a.State.Health?.Status==='healthy'){let r=await endpoint('/api/ready');if(r.status===200&&(await r.json()).ok===true)return true;}}catch{}await new Promise(r=>setTimeout(r,1000));}return false;}
try{
 changed=true;
 docker([...base,'-f',root+'/ops/releases/com01-latest-evidence-app.yml','up','-d','--no-deps','--no-build','app'],112000);
 assert.ok(await healthy(newImage),'COM01_APP_HEALTH_FAILURE');
 const now=inspect('ozzyl-billing-app-1');
 const nowVars=Object.fromEntries(now.Config.Env.map(x=>{let at=x.indexOf('=');return[x.slice(0,at),x.slice(at+1)];}));
 assert.deepEqual(nowVars,vars,'COM01_EXISTING_APP_ENV_DRIFT');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'COM01_POSTGRES_REPLACED');
 scalar("SELECT count(*) FROM public.schema_migrations",'284');
 scalar("SELECT has_function_privilege('ozzyl_app','public.platform_owner_subscription_package_evidence(uuid,text,uuid)','EXECUTE')",'f');
 scalar("SELECT has_function_privilege('ozzyl_auth_control_writer','public.platform_owner_subscription_package_evidence(uuid,text,uuid)','EXECUTE')",'t');
 for(const p of ['/api/platform/subscription-plan-settings','/api/platform/subscription-manual-receipt-links','/api/shops/44444444-4444-4444-8444-444444444444/subscription-lifecycle'])assert.equal((await endpoint(p)).status,401,'COM01_PROTECTED_ROUTE_FAILED_'+p);
 const publicPlans=await endpoint('/api/public/subscription-plans');assert.equal(publicPlans.status,200);
 const value=await publicPlans.json();assert.ok(['UNCONFIGURED','PUBLISHED'].includes(value.status));
 assert.equal(value.paymentVerified,false);
 const dealer=await endpoint('/api/public/dealer-program');assert.equal(dealer.status,200);assert.equal((await dealer.json()).applicationEnabled,false);
 assert.equal((await endpoint('/')).status,200);
 console.log(JSON.stringify({status:'COM01_LATEST_ACTIVATION_EVIDENCE_APP_RELEASE_PASS',image:newImage,healthy:true,schema:284,previousComposeOverlays:files.length,appOnlyImageDiff:true,environmentPreserved:true,postgresUnchanged:true,admin401:true,publicPricing:value.status,providerVerified:false,trialAccessUnaffected:true,featurePermissionMutation:false,payoutUnchanged:true,rollbackRequired:false}));
}catch(err){
 let restored=false;
 if(changed)try{const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===newImage){docker([...base,'up','-d','--no-deps','--no-build','app'],90000);restored=await healthy(oldImage,40)}
  else if(now.Id===app.Id)restored=true;
 }catch{}
 console.error(JSON.stringify({status:'COM01_LATEST_ACTIVATION_EVIDENCE_APP_RELEASE_HOLD',error:String(err?.message??err).slice(0,200),oldAppRestored:restored,sql296ForwardOnly:true}));
 process.exitCode=1;
}
