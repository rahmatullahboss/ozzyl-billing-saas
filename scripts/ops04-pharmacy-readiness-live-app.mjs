/** OPS04 read-only owner readiness screen, app-image-only guarded release.
 * Never apply a Pharmacy approval, data import, new schema or stock/financial mutation.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=process.cwd(),phase=process.argv[2];
assert.ok(['build','preflight','apply'].includes(phase)&&process.argv.length===3,'OPS04_READINESS_PHASE_INVALID');
if(phase==='apply')assert.equal(process.env.OPS04_READINESS_APP_APPLY,'YES','EXPLICIT_APP_ONLY_APPROVAL_REQUIRED');
const envFile='/data/pos/ozzyl-billing-production/.env.production';
assert.ok(existsSync(envFile),'PRODUCTION_CONFIG_NOT_FOUND');
process.loadEnvFile(envFile);
const env={...process.env,VITE_ENABLE_G07_CYCLE_COUNT:'true',VITE_ENABLE_G08_PRODUCT_VARIANTS:'true'};
const parent='ozzyl-billing:ops04-pharmacy-prepared-20261212';
const target='ozzyl-billing:ops04-pharmacy-readiness-20261212';
const source=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const main=execFileSync('git',['rev-parse','origin/main'],{cwd:root,encoding:'utf8'}).trim();
assert.equal(source,main,'REVIEWED_MAIN_REQUIRED');
assert.equal(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim(),'','DIRTY_RELEASE_SOURCE');
const run=(program,args,timeout=60000)=>execFileSync(program,args,
 {cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:16e6}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=name=>JSON.parse(docker(['inspect',name],16000))[0];
const image=name=>JSON.parse(docker(['image','inspect',name],16000))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q],24000);
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,parent,'LIVE_PARENT_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy','LIVE_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','LIVE_POSTGRES_UNHEALTHY');
assert.equal(app.HostConfig.ReadonlyRootfs,true);
assert.equal(app.HostConfig.Privileged,false);
assert.ok(app.HostConfig.CapDrop.includes('ALL'));
assert.ok(app.HostConfig.SecurityOpt.includes('no-new-privileges:true'));
const envMap=xs=>Object.fromEntries(xs.map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];}));
const liveEnv=envMap(app.Config.Env),parentImage=image(parent);
assert.notEqual(liveEnv.ENABLE_MUS04_PHARMACY,'true','PHARMACY_SALES_ACTIVATED');
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'299','SCHEMA_299_REQUIRED');
const ledger=sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').filter(Boolean).map(x=>x.split('|'));
assert.equal(MIGRATION_FILES.length,299,'MAIN_MIGRATION_MANIFEST_CHANGED');
assert.deepEqual(ledger.map(x=>x[0]),[...MIGRATION_FILES],'LIVE_SCHEMA_LINEAGE_DRIFT');
for(const [file,digest]of ledger)assert.equal(digest,
 createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex'),'SCHEMA_CHECKSUM_DRIFT_'+file);
assert.equal(sql("SELECT count(*) FROM public.medicine_reference_catalog"),'0','LIVE_MEDICINE_IMPORT_UNEXPECTED');
assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false','PHARMACY_APPROVAL_DRIFT');
const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,env,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'FRESH_DB_MEDIA_RESTORE_REQUIRED');
assert.equal(JSON.parse(backup.stdout).status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const storage=spawnSync(process.execPath,['scripts/storage-preflight.mjs'],{cwd:root,env,encoding:'utf8',timeout:20000});
assert.equal(storage.status,0,'STORAGE_PREFLIGHT_FAILED');
if(phase==='build'){
 const build=spawnSync('npm',['run','build'],{cwd:root,env,encoding:'utf8',timeout:180000,maxBuffer:16e6});
 assert.equal(build.status,0,'APP_BUILD_FAILED '+String(build.stderr).slice(-450));
 const existing=spawnSync('docker',['image','inspect',target],{cwd:root,env,encoding:'utf8',timeout:15000});
 if(existing.status!==0){
  const built=spawnSync('docker',['build','--pull=false','--build-arg','SOURCE_SHA='+source,
   '-f','ops/releases/ops04-pharmacy-readiness.Dockerfile','-t',target,'.'],
   {cwd:root,env,encoding:'utf8',timeout:220000,maxBuffer:20e6});
  assert.equal(built.status,0,'APP_IMAGE_BUILD_FAILED '+String(built.stderr).slice(-700));
 }
 assert.equal(image(target).Config.Labels?.['org.opencontainers.image.revision'],source,'IMAGE_SOURCE_NOT_PINNED');
 assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'LIVE_CHANGED_DURING_BUILD');
 console.log(JSON.stringify({status:'OPS04_READINESS_IMAGE_BUILT',sourceSha:source,image:target,productionChanged:false}));
 process.exit(0);
}
const candidate=image(target);
assert.equal(candidate.Config.Labels?.['org.opencontainers.image.revision'],source,'IMAGE_SOURCE_DRIFT');
assert.equal(candidate.Config.Labels?.['org.ozzyl.ops04.pharmacy-readiness'],'true');
assert.equal(candidate.Config.Labels?.['org.ozzyl.ops04.pharmacy-activated'],'false');
for(const [k,v]of Object.entries(parentImage.Config.Labels??{}))
 if(k.startsWith('org.ozzyl.')&&k!=='org.ozzyl.ops04.pharmacy-readiness')
  assert.equal(candidate.Config.Labels[k],v,'INHERITED_LABEL_DRIFT_'+k);
for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])
 assert.ok(isDeepStrictEqual(candidate.Config[k],parentImage.Config[k]),'IMAGE_RUNTIME_DRIFT_'+k);
const digest=path=>createHash('sha256').update(readFileSync(root+'/'+path)).digest('hex');
for(const path of ['dist/server/server.js','dist/web/index.html'])
 assert.equal(docker(['run','--rm','--network','none','--entrypoint','sha256sum',target,'/app/'+path],35000)
   .split(/\s+/)[0],digest(path),'BUILT_ARTIFACT_MISMATCH_'+path);
for(const [k,v]of Object.entries(liveEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=liveEnv.APP_ORIGIN;
const inherited=envMap(parentImage.Config.Env);
const overrides=Object.fromEntries(Object.entries(liveEnv).filter(([k,v])=>inherited[k]!==v));
assert.ok(Object.keys(overrides).length>12&&Object.keys(overrides).length<100,'RUNTIME_ENV_SCOPE_CHANGED');
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=98&&files.every(existsSync),'COMPOSE_HISTORY_INCOMPLETE');
const base=['compose','--env-file',envFile,...files.flatMap(x=>['-f',x])];
const compose=extra=>JSON.parse(docker([...base,...extra.flatMap(x=>['-f',x]),
 '--profile','setup','config','--format','json'],80000));
const overlay='/data/pos/ozzyl-billing-production/compose.ops04-readiness-20261212.yml';
const rollback='/data/pos/ozzyl-billing-production/compose.ops04-readiness-rollback-20261212.yml';
const proposed=['# App-only readiness UI; existing runtime variable references, no literal secrets.',
 'services:','  app:','    image: '+target,'    environment: !override',
 ...Object.keys(overrides).sort().map(k=>'      '+k+': '+String.fromCharCode(36)+'{'+k+'}')
].join('\n')+'\n';
const rollbackText='services:\n  app:\n    image: '+parent+'\n';
const temp='/tmp/ozzyl-ops04-readiness-'+process.pid+'.yml';
function safeWrite(path,content){
 if(existsSync(path))assert.equal(readFileSync(path,'utf8'),content,'RELEASE_OVERLAY_CHANGED');
 else writeFileSync(path,content,{flag:'wx',mode:0o600});
}
const activeFile=phase==='preflight'?temp:overlay;
const pgHash=docker([...base,'--profile','setup','config','--hash','postgres'],60000).match(/[0-9a-f]{64}/)?.[0];
assert.equal(pgHash,pg.Config.Labels?.['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_DRIFT');
const ready=async(name,n=45)=>{
 for(let i=0;i<n;i++){
  try{
   const running=inspect('ozzyl-billing-app-1');
   if(running.Config.Image===name&&running.State.Health?.Status==='healthy'){
    const result=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(7000)});
    if(result.status===200&&(await result.json()).ok===true)return true;
   }
  }catch{}
  if(i+1<n)await new Promise(resolve=>setTimeout(resolve,1000));
 }
 return false;
};
try{
 if(phase==='preflight')writeFileSync(temp,proposed,{flag:'wx',mode:0o600});
 else{safeWrite(overlay,proposed);safeWrite(rollback,rollbackText);}
 const before=compose([]),after=compose([activeFile]);
 const expected=structuredClone(before);
 expected.services.app.image=target;expected.services.app.environment=overrides;
 assert.ok(isDeepStrictEqual(after,expected),'UNRELATED_COMPOSE_CHANGE');
 assert.equal(await ready(parent,1),true,'LIVE_READY_FAILED');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'OPS04_READINESS_PREFLIGHT_PASS',sourceSha:source,
    image:target,schema:299,composeLayers:files.length,postgresUnchanged:true,
    pharmacyActivated:false,productionWrites:0,rollbackImage:parent}));
 }else{
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'CONCURRENT_APP_CHANGE');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'CONCURRENT_PG_CHANGE');
  let touched=false;
  try{
   touched=true;
   docker([...base,'-f',overlay,'up','-d','--no-deps','--no-build','app'],100000);
   assert.equal(await ready(target),true,'NEW_APP_NOT_READY');
   const live=inspect('ozzyl-billing-app-1');
   assert.deepEqual(envMap(live.Config.Env),liveEnv,'LIVE_ENV_CHANGED');
   for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt',
     'PortBindings','NetworkMode','Tmpfs'])
    assert.ok(isDeepStrictEqual(live.HostConfig[k],app.HostConfig[k]),'HOST_SECURITY_CHANGED_'+k);
   assert.deepEqual(live.Mounts.map(x=>[x.Source,x.Destination,x.RW]),
    app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'VOLUMES_CHANGED');
   assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'POSTGRES_CONTAINER_REPLACED');
   assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'299','SQL_LEDGER_CHANGED');
   assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false');
   const get=async path=>(await fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(6500)})).status;
   const shop='44444444-4444-4444-8444-444444444444';
   assert.equal(await get('/api/shops/'+shop+'/pharmacy/activation-readiness'),401,'READINESS_OWNER_AUTH');
   assert.equal(await get('/api/shops/'+shop+'/pharmacy/price-quote?productId='+shop+'&locationId='+shop+'&quantity=1'),404,'PHARMACY_MUST_STAY_DISABLED');
   assert.equal(await get('/api/shops/'+shop+'/retail/price-center'),401,'PRICE_CENTER_AUTH_CHANGED');
   console.log(JSON.stringify({status:'OPS04_READINESS_APP_LIVE_VERIFIED',
    sourceSha:source,image:target,pgContainerUnchanged:true,migrationReceipts:299,
    pharmacyActivated:false,readinessAnonymousHttp:401,disabledPharmacyHttp:404,
    composeLayers:files.length,rollbackRequired:false}));
  }catch(e){
   let rolledBack=false;
   if(touched)try{
    docker([...base,'-f',overlay,'-f',rollback,'up','-d','--no-deps','--no-build','app'],120000);
    rolledBack=await ready(parent,45);
   }catch{}
   console.error(JSON.stringify({status:'OPS04_READINESS_RELEASE_FAILED',
    rollbackHealthy:rolledBack,reason:String(e.message).slice(0,210)}));
   process.exitCode=2;
  }
 }
}finally{if(phase==='preflight')try{unlinkSync(temp)}catch{}}
