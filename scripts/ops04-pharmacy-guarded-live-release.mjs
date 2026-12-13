/** OPS04: guarded dormant Pharmacy code/schema admission. Never activates dispensing. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';

const root=process.cwd(),envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldImage='ozzyl-billing:gl05br-owner-ap-readiness-20261211';
const target='ozzyl-billing:ops04-pharmacy-prepared-20261212';
const overlay='/data/pos/ozzyl-billing-production/compose.ops04-prepared-20261212.yml';
const rollback='/data/pos/ozzyl-billing-production/compose.ops04-rollback-20261212.yml';
const pending=['311_pharmacy_reference_price_publication.sql',
 '312_pharmacy_batch_printed_mrp.sql','313_pharmacy_reference_binding_suggestions.sql'];
const phase=process.argv[2];
assert.ok(['build','preflight','apply'].includes(phase)&&process.argv.length===3,'OPS04_PHASE_INVALID');
if(phase==='apply')assert.equal(process.env.OPS04_CODE_ONLY_APPLY,'YES','OPS04_EXPLICIT_CODE_ONLY_APPROVAL_REQUIRED');
assert.ok(existsSync(envFile),'OPS04_PRODUCTION_ENV_UNAVAILABLE');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{
 cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:16e6}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const img=name=>JSON.parse(docker(['image','inspect',name]))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
const sha=(file)=>createHash('sha256').update(readFileSync(join(root,file))).digest('hex');
const source=run('git',['rev-parse','HEAD']),remote=run('git',['rev-parse','origin/main']);
assert.equal(source,remote,'OPS04_REVIEWED_MAIN_REQUIRED');
assert.equal(run('git',['status','--porcelain']),'','OPS04_DIRTY_RELEASE_CHECKOUT');
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,oldImage,'OPS04_LIVE_IMAGE_DRIFT');
assert.equal(app.State.Health?.Status,'healthy','OPS04_APP_NOT_HEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','OPS04_PG_NOT_HEALTHY');
assert.equal(app.HostConfig.ReadonlyRootfs,true,'OPS04_ROOTFS_NOT_READONLY');
assert.equal(app.HostConfig.Privileged,false,'OPS04_APP_PRIVILEGED');
assert.ok(app.HostConfig.CapDrop.includes('ALL'));
assert.ok(app.HostConfig.SecurityOpt.includes('no-new-privileges:true'));
const envMap=list=>Object.fromEntries(list.map(v=>{const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];}));
const liveEnv=envMap(app.Config.Env);
// Shared Web+Android build must preserve the system-wide inventory defaults.
// Build-time flags are not present in the server container's runtime Env.
env.VITE_ENABLE_G07_CYCLE_COUNT='true';
env.VITE_ENABLE_G08_PRODUCT_VARIANTS='true';
assert.notEqual(liveEnv.ENABLE_MUS04_PHARMACY,'true','OPS04_PHARMACY_UNEXPECTEDLY_ACTIVE');
for(const [k,v] of Object.entries({ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS'}))assert.equal(liveEnv[k],v,'OPS04_EXISTING_FLAG_DRIFT_'+k);
const old=img(oldImage);
const counts=sql("SELECT (SELECT count(*) FROM public.pharmacy_batches),"+
 " (SELECT count(*) FROM public.pharmacy_product_controls WHERE enabled),"+
 " (SELECT count(*) FROM public.pharmacy_operator_approvals WHERE active),"+
 " COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')");
assert.equal(counts,'0|0|0|false','OPS04_PHARMACY_AUTHORITY_OR_BATCHES_EXIST');
const schemaNames=[...MIGRATION_FILES];assert.deepEqual(schemaNames.slice(296),pending,'OPS04_PENDING_MIGRATIONS_DRIFT');
const installed=sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename');
const ledger=installed.split('\n').filter(Boolean).map(v=>v.split('|'));
assert.equal(ledger.length,296,'OPS04_PRODUCTION_LEDGER_NOT_296');
assert.deepEqual(ledger.map(x=>x[0]),schemaNames.slice(0,296),'OPS04_PRODUCTION_LEDGER_NONPREFIX');
for(const [file,digest] of ledger)assert.equal(digest,sha('sql/'+file),'OPS04_MIGRATION_CHECKSUM_'+file);
assert.equal(sql("SELECT to_regclass('public.medicine_reference_catalog') IS NULL"),'t','OPS04_REFERENCE_SCHEMA_ALREADY_EXISTS');
const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,env,encoding:'utf8',timeout:22000});
assert.equal(backup.status,0,'OPS04_PAIRED_BACKUP_NOT_FRESH');
const backupProof=JSON.parse(backup.stdout);
assert.equal(backupProof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const storage=spawnSync(process.execPath,['scripts/storage-preflight.mjs'],
 {cwd:root,env,encoding:'utf8',timeout:20000});
assert.equal(storage.status,0,'OPS04_STORAGE_INSUFFICIENT');
if(phase==='build'){
 const build=spawnSync('npm',['run','build'],{cwd:root,env,encoding:'utf8',timeout:140000,maxBuffer:18e6});
 assert.equal(build.status,0,'OPS04_BUILD_FAIL '+String(build.stderr).slice(-450));
 assert.ok(existsSync(join(root,'dist/server/server.js')));
 const existing=spawnSync('docker',['image','inspect',target],{cwd:root,env,encoding:'utf8',timeout:18000});
 if(existing.status===0){
  assert.equal(img(target).Config.Labels?.['org.opencontainers.image.revision'],source,'OPS04_IMAGE_TAG_COLLISION');
 }else{
  const args=['build','--pull=false','--build-arg','SOURCE_SHA='+source,
   '-f','ops/releases/ops04-pharmacy-prepared.Dockerfile','-t',target,'.'];
  const built=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:200000,maxBuffer:16e6});
  assert.equal(built.status,0,'OPS04_DOCKER_BUILD_FAIL '+String(built.stderr).slice(-700));
 }
 console.log(JSON.stringify({status:'OPS04_IMAGE_READY',image:target,sourceSha:source,
  pharmacyActivation:false,currentAppUnchanged:inspect('ozzyl-billing-app-1').Id===app.Id}));
 process.exit(0);
}
const candidate=img(target);
assert.equal(candidate.Config.Labels?.['org.opencontainers.image.revision'],source,'OPS04_IMAGE_SHA_DRIFT');
assert.equal(candidate.Config.Labels?.['org.ozzyl.ops04.pharmacy-prepared'],'true');
assert.equal(candidate.Config.Labels?.['org.ozzyl.ops04.pharmacy-activated'],'false');
for(const key of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck']){
 assert.ok(isDeepStrictEqual(candidate.Config[key],old.Config[key]),'OPS04_IMAGE_CONFIG_'+key);
}
for(const [key,value] of Object.entries(old.Config.Labels??{})){
 if(key.startsWith('org.ozzyl.'))assert.equal(candidate.Config.Labels?.[key],value,'OPS04_INHERITED_LABEL_'+key);
}
const imageHash=file=>docker(['run','--rm','--network','none','--entrypoint','sha256sum',
 target,'/app/'+file],35000).split(/\s+/)[0];
for(const file of ['dist/server/server.js',...pending.map(f=>'dist/sql/'+f)]){
 const local=file.startsWith('dist/sql/')?'sql/'+file.split('/').pop():file;
 assert.equal(imageHash(file),sha(local),'OPS04_IMAGE_HASH_'+file);
}
for(const [key,value] of Object.entries(liveEnv)){env[key]=value;env['BILLING_'+key]=value;}
env.BILLING_PUBLIC_ORIGIN=liveEnv.APP_ORIGIN;
const baseEnv=envMap(old.Config.Env);
const overrides=Object.fromEntries(Object.entries(liveEnv).filter(([k,v])=>baseEnv[k]!==v));
assert.ok(Object.keys(overrides).length>12&&Object.keys(overrides).length<100,'OPS04_RUNTIME_OVERRIDE_COUNT_DRIFT');
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=90&&files.every(existsSync),'OPS04_COMPOSE_HISTORY_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const compose=args=>docker([...base,...args,'--profile','setup','config','--format','json'],80000);
const proposed=[
 '# OPS04: exact dormant pharmacy code + schema image; environment references only.',
 'services:','  app:','    image: '+target,'    environment: !override',
 ...Object.keys(overrides).sort().map(k=>'      '+k+': '+String.fromCharCode(36)+'{'+k+'}'),
 '  migrate:','    image: '+target
].join('\n')+'\n';
const rollbackYaml='services:\n  app:\n    image: '+oldImage+'\n';
const tmp='/tmp/ozzyl-ops04-preflight-'+process.pid+'.yml';
const activeFile=phase==='preflight'?tmp:overlay;
function persist(path,body){
 if(existsSync(path))assert.equal(readFileSync(path,'utf8'),body,'OPS04_OVERLAY_DRIFT');
 else writeFileSync(path,body,{flag:'wx',mode:0o600});
}
try{
 if(phase==='preflight')writeFileSync(tmp,proposed,{flag:'wx',mode:0o600});
 else{persist(overlay,proposed);persist(rollback,rollbackYaml);}
 const before=JSON.parse(compose([]));
 const after=JSON.parse(compose(['-f',activeFile]));
 const expected=structuredClone(before);
 expected.services.app.image=target;expected.services.migrate.image=target;
 expected.services.app.environment=overrides;
 assert.ok(isDeepStrictEqual(after,expected),'OPS04_COMPOSE_UNRELATED_DIFF');
 const pgHash=docker([...base,'--profile','setup','config','--hash','postgres'],60000).match(/[0-9a-f]{64}/)?.[0];
 assert.equal(pgHash,pg.Config.Labels?.['com.docker.compose.config-hash'],'OPS04_POSTGRES_COMPOSE_DRIFT');
 const ready=async(name,attempts=40)=>{
  for(let i=0;i<attempts;i++){
   try{const current=inspect('ozzyl-billing-app-1');
    if(current.Config.Image===name&&current.State.Health?.Status==='healthy'){
     const response=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(7000)});
     if(response.status===200&&(await response.json()).ok===true)return true;
    }
   }catch{}
   if(i+1<attempts)await new Promise(resolve=>setTimeout(resolve,1000));
  }
  return false;
 };
 assert.equal(await ready(oldImage,1),true,'OPS04_PARENT_HEALTH_ENDPOINT_FAILED');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'OPS04_CODE_ONLY_PREFLIGHT_PASS',
   image:target,sourceSha:source,currentSchema:296,pendingMigrations:pending,
   composeLayers:files.length,postgresComposeExact:true,inheritedRuntimeExact:true,
   priorBackupUtc:backupProof.latestUtc,pharmacyGlobalApproved:false,
   enabledPharmacyProducts:0,pharmacyActivation:false,productionWrites:0}));
 }else{
  const freshApp=inspect('ozzyl-billing-app-1'),freshPg=inspect('ozzyl-billing-postgres-1');
  assert.equal(freshApp.Id,app.Id,'OPS04_CONCURRENT_APP_CHANGE');
  assert.equal(freshPg.Id,pg.Id,'OPS04_CONCURRENT_PG_CHANGE');
  const command=args=>docker([...base,'-f',overlay,'--profile','setup',...args],130000);
  let attempted=false;
  try{
   const migration=command(['run','--rm','--no-deps','migrate']);
   assert.ok(migration.includes('MIGRATION_PASS'),'OPS04_MIGRATION_RESULT_MISSING');
   assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'299','OPS04_SCHEMA_NOT_299');
   for(const file of pending)assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+file+"'"),sha('sql/'+file));
   assert.equal(sql("SELECT count(*) FROM public.medicine_reference_catalog"),'0');
   assert.equal(sql("SELECT count(*) FROM public.pharmacy_reference_binding_events"),'0');
   assert.equal(sql("SELECT count(*) FROM public.pharmacy_batches"),'0');
   attempted=true;
   command(['up','-d','--no-deps','--no-build','app']);
   assert.equal(await ready(target,45),true,'OPS04_CANDIDATE_APP_UNHEALTHY');
   const deployed=inspect('ozzyl-billing-app-1');
   assert.deepEqual(envMap(deployed.Config.Env),liveEnv,'OPS04_LIVE_ENV_DIFF');
   for(const key of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','PortBindings','NetworkMode','Tmpfs']){
    assert.ok(isDeepStrictEqual(deployed.HostConfig[key],app.HostConfig[key]),'OPS04_SECURITY_DRIFT_'+key);
   }
   assert.deepEqual(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),
    app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'OPS04_MOUNTS_DRIFT');
   assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'OPS04_PG_CONTAINER_CHANGED');
   const get=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(7000)});
   assert.equal((await get('/api/public-config')).status,200);
   const shop='44444444-4444-4444-8444-444444444444';
   assert.equal((await get('/api/shops/'+shop+'/pharmacy/price-quote?productId='+shop+'&locationId='+shop+'&quantity=1')).status,404,
     'OPS04_PHARMACY_MUST_STAY_DISABLED');
   assert.equal((await get('/api/platform/medicine-prices/history')).status,401);
   assert.equal((await get('/api/shops/'+shop+'/retail/price-center')).status,401);
   assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false');
   assert.equal(sql("SELECT count(*) FROM public.pharmacy_product_controls WHERE enabled"),'0');
   console.log(JSON.stringify({status:'OPS04_DORMANT_CODE_SCHEMA_LIVE_VERIFIED',
    image:target,sourceSha:source,migrationReceipts:299,previousImage:oldImage,
    postgresUnchanged:true,existingFlagsPreserved:true,pharmacyActivated:false,
    referencePriceCatalogRows:0,anonymousPharmacyQuoteHttp:404,rollbackRequired:false}));
  }catch(e){
   let rollbackHealthy=false;
   if(attempted)try{
    docker([...base,'-f',overlay,'-f',rollback,'up','-d','--no-deps','--no-build','app'],120000);
    rollbackHealthy=await ready(oldImage,45);
   }catch{}
   console.error(JSON.stringify({status:'OPS04_RELEASE_FAILED',phase:attempted?'app':'migration',
    rollbackHealthy,error:String(e.message).slice(0,220)}));
   process.exitCode=2;
  }
 }
}finally{if(phase==='preflight')try{unlinkSync(tmp)}catch{}}
