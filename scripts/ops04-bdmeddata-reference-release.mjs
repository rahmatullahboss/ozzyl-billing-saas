/** Exact-parent OPS04 SQL316 + BDMedData reference-only app release. No source import, dispensing, credentials, or financial writer change. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),phase=process.argv[2];
assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3,'INVALID_PHASE');
if(phase==='apply')assert.equal(process.env.OPS04_BDMEDDATA_REFERENCE_APPLY,'YES','EXPLICIT_CODE_SCHEMA_APPROVAL_REQUIRED');
const oldImage='ozzyl-billing:ops04-medicine-variant-20261212',newImage='ozzyl-billing:ops04-bdmeddata-reference-20261213';
const parentSource='56eda6343716cd53b8cbb35777998ea48424e241',migration='316_bdmeddata_reference_source.sql';
const source=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
assert.equal(source,execFileSync('git',['rev-parse','origin/main'],{cwd:root,encoding:'utf8'}).trim(),'REVIEWED_MAIN_REQUIRED');
assert.equal(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim(),'','DIRTY_RELEASE_CHECKOUT');
const changed=execFileSync('git',['diff','--name-only',parentSource,source],{cwd:root,encoding:'utf8'}).trim().split('\n').filter(Boolean);
const runtime=changed.filter(x=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(x));
const allowed=[
 'src/migration-manifest.ts','sql/'+migration,'src/pharmacy/bdmeddata-admission.mjs','src/pharmacy/bdmeddata-missing-import.mjs','src/pharmacy/hms-reviewer-trust-registry.mjs','src/pharmacy/medicine-lookup-routes.ts','web/pharmacy/MedicineMasterLookup.tsx'];
assert.deepEqual(runtime.sort(),allowed.sort(),'UNRELATED_RUNTIME_CHANGE');
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const overlay='/data/pos/ozzyl-billing-production/compose.ops04-bdmeddata-reference-20261213.yml';
const rollback='/data/pos/ozzyl-billing-production/compose.ops04-bdmeddata-reference-rollback-20261213.yml';
process.loadEnvFile(envFile);
const env={...process.env};
const run=(program,args,timeout=60000)=>execFileSync(program,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:20e6}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=n=>JSON.parse(docker(['inspect',n],20000))[0];
const img=n=>JSON.parse(docker(['image','inspect',n],20000))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
const sha=f=>createHash('sha256').update(readFileSync(root+'/'+f)).digest('hex');
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.State.Health?.Status,'healthy');assert.equal(pg.State.Health?.Status,'healthy');
assert.equal(app.Config.Image,oldImage,'LIVE_PARENT_DRIFT');assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parentSource);
assert.equal(app.Config.Labels['com.docker.compose.project'],'ozzyl-billing');
assert.equal(app.HostConfig.ReadonlyRootfs,true);assert.equal(app.HostConfig.Init,true);assert.equal(app.HostConfig.Privileged,false);
assert.deepEqual(app.HostConfig.CapDrop,['ALL']);assert.ok(app.HostConfig.SecurityOpt?.includes('no-new-privileges:true'));
const oldImg=img(oldImage),newImg=img(newImage);
for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])
 assert.ok(isDeepStrictEqual(oldImg.Config[k],newImg.Config[k]),'IMAGE_INHERITED_DRIFT_'+k);
assert.equal(newImg.Config.Labels['org.opencontainers.image.revision'],source);
assert.equal(newImg.Config.Labels['org.ozzyl.ops04.bdmeddata-reference'],'true');
for(const [k,v]of Object.entries(oldImg.Config.Labels??{}))if(k.startsWith('org.ozzyl.'))assert.equal(newImg.Config.Labels[k],v,'IMAGE_LABEL_DRIFT_'+k);
const imageHash=p=>docker(['run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/'+p],45000).split(/\s+/)[0];
for(const p of ['dist/server/server.js','dist/server/migrate.js','dist/web/index.html'])
 assert.equal(imageHash(p),sha(p),'IMAGE_BUILD_HASH_'+p);
assert.equal(imageHash('dist/sql/'+migration),sha('sql/'+migration));
const envMap=items=>Object.fromEntries(items.map(x=>{const i=x.indexOf('=');assert.ok(i>0);return[x.slice(0,i),x.slice(i+1)];}));
const liveEnv=envMap(app.Config.Env);
for(const [k,v]of Object.entries({ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_PLATFORM_ENABLED:'true'}))assert.equal(liveEnv[k],v,'LIVE_FLAG_DRIFT_'+k);
for(const k of ['ENABLE_MUS04_PHARMACY','OZZYL_MEDEX_FALLBACK_ALLOWED','DEALER_PUBLIC_APPLICATION_ENABLED'])assert.notEqual(liveEnv[k],'true','UNEXPECTED_ACTIVATION_'+k);
for(const [k,v]of Object.entries(liveEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=liveEnv.APP_ORIGIN;
const oldImageEnv=envMap(oldImg.Config.Env),overrides=Object.fromEntries(Object.entries(liveEnv).filter(([k,v])=>oldImageEnv[k]!==v));
assert.ok(Object.keys(overrides).length>=20&&Object.keys(overrides).length<=80);
for(const k of Object.keys(overrides))assert.match(k,/^[A-Z][A-Z0-9_]*$/);
assert.equal(MIGRATION_FILES.length,302);assert.equal(MIGRATION_FILES.at(-1),migration);
function verifyLedger(allowPending){
 const ledger=sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').filter(Boolean).map(x=>x.split('|'));
 assert.ok(ledger.length===302||(allowPending&&ledger.length===301),'CANONICAL_SCHEMA_COUNT');
 assert.deepEqual(ledger.map(x=>x[0]),MIGRATION_FILES.slice(0,ledger.length),'MIGRATION_LINEAGE');
 for(const [name,digest]of ledger)assert.equal(digest,sha('sql/'+name),'MIGRATION_CHECKSUM_'+name);
 return ledger.length;
}
const initialSchema=verifyLedger(true);
assert.equal(sql("SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.medicine_reference_catalog'::regclass AND conname='medicine_reference_bdmeddata_identity_check')"),initialSchema===302?'t':'f');
const deny=[
 "SELECT has_table_privilege('ozzyl_app','public.medicine_reference_catalog','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.medicine_reference_catalog','UPDATE')",
 "SELECT has_table_privilege('ozzyl_app','public.medicine_reference_catalog','DELETE')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_payment_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_refund_candidate(uuid,uuid)','EXECUTE')"
];
function verifyDenied(){for(const q of deny)assert.equal(sql(q),'f','RESTRICTED_WRITER_DRIFT');}
verifyDenied();
assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false');
assert.equal(sql('SELECT count(*) FROM public.pharmacy_product_controls WHERE enabled'),'0');
const tables=['shop_medicine_primary_evidence','medicine_reference_catalog','medicine_reference_price_publications','medicine_reference_price_revisions','pharmacy_reference_binding_events','pharmacy_batches','pharmacy_operator_approvals','purchase_receipts','purchase_payables','purchase_supplier_payments','purchase_supplier_returns','purchase_supplier_refund_receipts','gl_journal_entries','gl_journal_source_audit','gl_payment_mapping_revisions'];
const census=()=>tables.map(t=>sql('SELECT count(*) FROM public.'+t));
const before=census();
const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{cwd:root,env,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'PAIRED_BACKUP_NOT_FRESH');
const proof=JSON.parse(backup.stdout);assert.equal(proof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(proof.privateMediaJoinedRestoreEvidence,true);assert.ok(Date.now()-Date.parse(proof.latestUtc)<12*3600_000);
const storage=spawnSync(process.execPath,['scripts/storage-preflight.mjs'],{cwd:root,env,encoding:'utf8',timeout:20000});assert.equal(storage.status,0,'STORAGE_PREFLIGHT_FAILED');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=90&&files.every(existsSync),'COMPOSE_LINEAGE_FILE_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(x=>['-f',x])];
const pgHash=docker([...base,'--profile','setup','config','--hash','postgres'],60000).match(/[a-f0-9]{64}/)?.[0];
assert.equal(pgHash,pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_HASH_MISMATCH');
const yaml=['# OPS04 BDMedData reference: exact app and canonical migration image; environment references only.','services:','  app:','    image: '+newImage,'    environment: !override',...Object.keys(overrides).sort().map(k=>'      '+k+': '+String.fromCharCode(36)+'{'+k+'}'),'  migrate:','    image: '+newImage].join('\n')+'\n';
const rollbackYaml='services:\n  app:\n    image: '+oldImage+'\n';
const temp='/tmp/ozzyl-ops04-bdmeddata-release-'+process.pid+'.yml',overlayFile=phase==='preflight'?temp:overlay;
const persist=(p,c)=>{if(existsSync(p))assert.equal(readFileSync(p,'utf8'),c,'OVERLAY_DRIFT');else writeFileSync(p,c,{flag:'wx',mode:0o600});};
const get=p=>fetch('http://127.0.0.1:18788'+p,{signal:AbortSignal.timeout(6500)});
const ready=async(name,max=35)=>{
 for(let i=0;i<max;i++){try{const r=inspect('ozzyl-billing-app-1');if(r.Config.Image===name&&r.State.Health?.Status==='healthy'){const x=await get('/api/ready');if(x.status===200&&(await x.json()).ok===true)return true;}}catch{}if(i+1<max)await new Promise(r=>setTimeout(r,1000));}return false;
};
try{
 if(phase==='preflight')persist(temp,yaml);else{persist(overlay,yaml);persist(rollback,rollbackYaml);}
 const parse=extra=>JSON.parse(docker([...base,...extra.flatMap(x=>['-f',x]),'--profile','setup','config','--format','json'],65000));
 const current=parse([]),next=parse([overlayFile]),expected=structuredClone(current);
 expected.services.app.image=newImage;expected.services.app.environment=overrides;expected.services.migrate.image=newImage;
 assert.ok(isDeepStrictEqual(next,expected),'UNRELATED_COMPOSE_DIFF');
 const svc=next.services.app;
 assert.equal(svc.read_only,true);assert.equal(svc.init,true);assert.equal(svc.restart,'unless-stopped');
 assert.ok(svc.cap_drop.includes('ALL'));assert.ok(svc.security_opt.includes('no-new-privileges:true'));
 assert.deepEqual(svc.healthcheck.test,app.Config.Healthcheck.Test);
 assert.deepEqual(Object.keys(svc.networks),['private']);assert.ok(app.NetworkSettings.Networks['ozzyl-billing_private']);
 assert.equal(svc.ports.length,1);assert.equal(svc.ports[0].target,8788);assert.equal(String(svc.ports[0].published),'18788');assert.equal(svc.ports[0].host_ip,'127.0.0.1');
 assert.equal(app.HostConfig.PortBindings['8788/tcp'][0].HostPort,'18788');assert.equal(app.HostConfig.PortBindings['8788/tcp'][0].HostIp,'127.0.0.1');
 assert.equal(svc.volumes.length,1);assert.equal(svc.volumes[0].source,'/data/pos/ozzyl-billing-private-media');assert.equal(svc.volumes[0].target,'/app/product-media');
 assert.ok(app.Mounts.some(x=>x.Source===svc.volumes[0].source&&x.Destination===svc.volumes[0].target));
 assert.ok(await ready(oldImage,1),'PARENT_API_NOT_READY');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'OPS04_BDMEDDATA_REFERENCE_PREFLIGHT_PASS',sourceSha:source,schema:initialSchema,pending:initialSchema===301?[migration]:[],postgresComposeHashMatch:true,envKeys:Object.keys(overrides).length,composeLayers:files.length,backupVerifiedAt:proof.latestUtc,productionChanged:false}));
 }else{
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'CONCURRENT_APP_CHANGE');assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'CONCURRENT_PG_CHANGE');
  let attempted=false;
  try{
   const cmd=args=>docker([...base,'-f',overlay,'--profile','setup',...args],100000);
   const output=cmd(['run','--rm','--no-deps','migrate']);assert.ok(output.includes('MIGRATION_PASS'),'CANONICAL_MIGRATION_FAILED');
   assert.equal(verifyLedger(false),302);
   assert.equal(sql("SELECT relforcerowsecurity FROM pg_class WHERE oid='public.medicine_reference_catalog'::regclass"),'t');
    assert.equal(sql("SELECT count(*) FROM public.medicine_reference_catalog WHERE source='BDMEDDATA'"),'0');
    assert.equal(sql("SELECT count(*) FROM pg_constraint WHERE conrelid='public.medicine_reference_catalog'::regclass AND conname='medicine_reference_bdmeddata_identity_check' AND convalidated"),'1');
   assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.shop_medicine_evidence_revisions','SELECT'),has_table_privilege('ozzyl_app','public.shop_medicine_evidence_revisions','INSERT'),has_table_privilege('ozzyl_app','public.shop_medicine_evidence_revisions','UPDATE'),has_table_privilege('ozzyl_app','public.shop_medicine_evidence_revisions','DELETE')"),'t|t|f|f');
   verifyDenied();assert.deepEqual(census(),before,'PROTECTED_ROW_COUNT_DRIFT');
   attempted=true;cmd(['up','-d','--no-deps','--no-build','app']);
   assert.ok(await ready(newImage,35),'NEW_APP_UNHEALTHY');
   const deployed=inspect('ozzyl-billing-app-1');assert.equal(deployed.Config.Labels['org.opencontainers.image.revision'],source);
   assert.deepEqual(envMap(deployed.Config.Env),liveEnv,'APP_ENVIRONMENT_DRIFT');
   for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])
    assert.ok(isDeepStrictEqual(deployed.HostConfig[k],app.HostConfig[k]),'APP_HOST_SETTING_DRIFT_'+k);
   assert.deepEqual(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),app.Mounts.map(x=>[x.Source,x.Destination,x.RW]));
   assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CONTAINER_CHANGED');
   assert.equal(verifyLedger(false),302);verifyDenied();assert.deepEqual(census(),before,'PROTECTED_ROW_COUNT_DRIFT');
   assert.equal(sql("SELECT COALESCE((SELECT approved::text FROM public.pharmacy_global_authority WHERE singleton_id=1),'false')"),'false');
   const shop='44444444-4444-4444-8444-444444444444';
   const lookup=await get('/api/shops/'+shop+'/pharmacy/medicines?q=Example');
   const denied=await fetch('http://127.0.0.1:18788/api/shops/'+shop+'/pharmacy/medicine-evidence',{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:'{}',signal:AbortSignal.timeout(6500)});
   assert.ok([401,403].includes(lookup.status)&&[401,403].includes(denied.status),'ANONYMOUS_MEDICINE_ACCESS');
   const revisionPath='/api/shops/'+shop+'/pharmacy/medicine-evidence/'+shop+'/revisions';
   assert.ok([401,403].includes((await get(revisionPath)).status),'ANONYMOUS_REVISION_HISTORY');
   const revisionDenied=await fetch('http://127.0.0.1:18788'+revisionPath,{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:'{}',signal:AbortSignal.timeout(6500)});
   assert.ok([401,403].includes(revisionDenied.status),'ANONYMOUS_REVISION_WRITE');

   assert.equal((await get('/api/shops/'+shop+'/pharmacy/price-quote?productId='+shop+'&locationId='+shop+'&quantity=1')).status,404);
   assert.equal((await get('/api/shops/'+shop+'/accounting/supplier-ap-payment-evidence')).status,401);
   assert.equal((await get('/api/public-config')).status,200);
   console.log(JSON.stringify({status:'OPS04_BDMEDDATA_REFERENCE_LIVE_VERIFIED',sourceSha:source,image:newImage,schema:302,postgresContainerUnchanged:true,environmentExact:true,hostSecurityExact:true,protectedRowsUnchanged:true,anonymousLookupHttp:lookup.status,anonymousEvidenceHttp:denied.status,pharmacyActivated:false,medexAutomaticLookup:false,rollbackRequired:false}));
  }catch(e){
   let rollbackHealthy=false;
   if(attempted)try{docker([...base,'-f',overlay,'-f',rollback,'up','-d','--no-deps','--no-build','app'],100000);rollbackHealthy=await ready(oldImage,40);}catch{}
   console.error(JSON.stringify({status:'OPS04_BDMEDDATA_REFERENCE_RELEASE_FAILED',phase:attempted?'app':'schema',error:e.code==='ERR_ASSERTION'?String(e.message).split('\n')[0].slice(0,150):'Guarded operator command failed',rollbackHealthy,forwardSchemaRetained:true}));
   process.exitCode=2;
  }
 }
}finally{if(phase==='preflight')try{unlinkSync(temp);}catch{}}
