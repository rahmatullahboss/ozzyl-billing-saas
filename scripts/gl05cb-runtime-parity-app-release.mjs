/** GL05CB: controlled app-only rebaseline of GL05BX with exact runtime parity.
 * Historical app Compose inputs were lost. This independent gate checks current
 * runtime and preserved PostgreSQL hash; no financial posting is authorized.
 * Only env VARIABLE REFERENCES are written, never credential values.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,unlinkSync,appendFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const parentSource='cbd761f91223f2b7d4dd35e26e80f8bb39305c2e';
const overlay='/data/pos/ozzyl-billing-production/compose.gl05cb-runtime-parity-20261212.yml';
const rollback='/data/pos/ozzyl-billing-production/compose.gl05cb-rollback-20261212.yml';
const source=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',timeout:10000}).trim();
const oldImage='ozzyl-billing:gl05bx-ap-full-cohort-20261212';
const newImage='ozzyl-billing:gl05cb-payment-evidence-20261212';
const phase=process.argv[2];
const delta=execFileSync('git',['diff','--name-only',parentSource,source],
 {cwd:root,encoding:'utf8',timeout:10000}).trim().split('\n').filter(Boolean);
const allowed=new Set([
 'browser-tests/gl-fiscal.spec.ts',
 'src/retail/gl-chart-routes.ts',
 'src/retail/gl-supplier-ap-payment-evidence.ts',
 'tests/gl05bz-supplier-ap-payment-evidence.test.ts',
 'web/retail/GLSupplierApReadiness.tsx',
 'web/retail/GLSupplierApPaymentEvidence.tsx',
 'ops/releases/gl05cb-payment-evidence.Dockerfile',
 'ops/releases/gl05cb-payment-evidence.Dockerfile.dockerignore',
 'scripts/gl05cb-runtime-parity-app-release.mjs',
 'docs/POS-GL05CB-PINNED-AP-PAYMENT-EVIDENCE-20261212-BN.md'
]);
assert.ok(delta.length>=6&&delta.every(p=>allowed.has(p)),
 'GL05CB_UNRELATED_SOURCE_CHANGE_IN_PINNED_RELEASE');
const stage=name=>{if(phase==='app')appendFileSync(
 '/data/pos/ozzyl-billing-production/logs/gl05cb-release-steps-20261212.log',
 JSON.stringify({at:new Date().toISOString(),step:name})+'\n',{mode:0o600});
};
assert.ok(['preflight','app'].includes(phase)&&process.argv.length===3,'GL05CB_INVALID_PHASE');
if(phase==='app')assert.equal(process.env.GL05CB_APPROVED_APP_REBASELINE,'YES',
 'GL05CB_EXPLICIT_APPROVAL_MISSING');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(program,args,timeout=60000)=>execFileSync(program,args,{
 cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:12e6}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=n=>JSON.parse(docker(['inspect',n],20000))[0];
const img=n=>JSON.parse(docker(['image','inspect',n],20000))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],20000);
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(pg.State.Health?.Status,'healthy');
assert.equal(app.Config.Image,oldImage,'PARENT_IMAGE_DRIFT');
assert.equal(app.Config.Labels['com.docker.compose.project'],'ozzyl-billing');
assert.equal(app.HostConfig.ReadonlyRootfs,true);
assert.equal(app.HostConfig.Init,true);
assert.equal(app.HostConfig.Privileged,false);
assert.deepEqual(app.HostConfig.CapDrop,['ALL']);
assert.ok(app.HostConfig.SecurityOpt?.includes('no-new-privileges:true'));
const envMap=items=>Object.fromEntries(items.map(x=>{
 const idx=x.indexOf('=');assert.ok(idx>0);return [x.slice(0,idx),x.slice(idx+1)];
}));
const liveEnv=envMap(app.Config.Env);
const oldImg=img(oldImage),newImg=img(newImage);
for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])
 assert.ok(isDeepStrictEqual(oldImg.Config[k],newImg.Config[k]),'IMAGE_INHERITED_DRIFT_'+k);
const labels=newImg.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],source);
for(const [k,v] of Object.entries({
 'org.ozzyl.gl05cb.payment-evidence':'true',
  'org.ozzyl.gl05bx.aggregate-census':'true',
  'org.ozzyl.gl05bu.source-integrity':'true',
 'org.ozzyl.gl05cb.financial-posting':'false',
  'org.ozzyl.gl05bx.financial-posting':'false',
  'org.ozzyl.gl05bu.financial-posting':'false',
 'org.ozzyl.gl05bn.receipt-picker':'true',
 'org.ozzyl.gl05bn.financial-posting':'false',
 'org.ozzyl.gl05bk.owner-mapping-readiness':'true',
 'org.ozzyl.gl05bj.supplier-ap-reconcile-readonly':'true',
 'org.ozzyl.gl05bi.private-ap-engine':'true',
 'org.ozzyl.inventory.g07-build':'true','org.ozzyl.inventory.g08-build':'true'
}))assert.equal(labels[k],v,'CANDIDATE_IMAGE_LABEL_DRIFT_'+k);
for(const [key,value] of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(liveEnv[key],value,'LIVE_FEATURE_FLAG_DRIFT_'+key);
assert.notEqual(liveEnv.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const [k,v] of Object.entries(liveEnv)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=liveEnv.APP_ORIGIN;
const baseImageEnv=envMap(oldImg.Config.Env);
const overrides=Object.fromEntries(Object.entries(liveEnv)
 .filter(([k,v])=>baseImageEnv[k]!==v));
assert.ok(Object.keys(overrides).length>=20&&Object.keys(overrides).length<=80);
for(const key of Object.keys(overrides))assert.match(key,/^[A-Z][A-Z0-9_]*$/);
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=90&&files.every(existsSync),'COMPOSE_LINEAGE_FILE_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(x=>['-f',x])];
const hash=service=>docker([...base,'--profile','setup','config','--hash',service],60000)
 .match(/[a-f0-9]{64}/)?.[0]??null;
assert.equal(hash('postgres'),pg.Config.Labels['com.docker.compose.config-hash'],
 'POSTGRES_COMPOSE_HASH_MISMATCH');
const historicalAppHash=hash('app'),actualAppHash=app.Config.Labels['com.docker.compose.config-hash'];
assert.match(actualAppHash,/^[a-f0-9]{64}$/);
const yaml=[
 '# GL05CB Owner recorded AP payment audit app-only runtime parity; no literal credentials.',
 'services:','  app:','    image: '+newImage,'    environment: !override',
 ...Object.keys(overrides).sort().map(k=>'      '+k+': '+String.fromCharCode(36)+'{'+k+'}')
].join('\n')+'\n';
const rollbackYaml='services:\n  app:\n    image: '+oldImage+'\n';
const temp='/tmp/ozzyl-gl05cb-runtime-parity-probe-20261212.yml';
const overlayFile=phase==='preflight'?temp:overlay;
const persist=(p,content)=>{
 if(existsSync(p))assert.equal(readFileSync(p,'utf8'),content,'LIVE_OVERLAY_DRIFT');
 else writeFileSync(p,content,{flag:'wx',mode:0o600});
};
try{
 if(phase==='preflight')writeFileSync(temp,yaml,{flag:'w',mode:0o600});
 else {persist(overlay,yaml);persist(rollback,rollbackYaml);}
 const parse=extra=>JSON.parse(docker([...base,
  ...extra.flatMap(x=>['-f',x]),'--profile','setup','config','--format','json'],65000));
 const current=parse([]),next=parse([overlayFile]);
 assert.equal(current.name,'ozzyl-billing');
 const expected=structuredClone(current);
 expected.services.app.image=newImage;
 expected.services.app.environment=overrides;
 assert.ok(isDeepStrictEqual(next,expected),'COMPOSE_APP_ONLY_DIFF_NOT_PROVEN');
 assert.deepEqual(next.services.app.environment,overrides);
 const svc=next.services.app;
 assert.equal(svc.read_only,true);
 assert.equal(svc.init,true);
 assert.equal(svc.restart,'unless-stopped');
 assert.ok(svc.cap_drop.includes('ALL'));
 assert.ok(svc.security_opt.includes('no-new-privileges:true'));
 assert.deepEqual(svc.healthcheck.test,app.Config.Healthcheck.Test);
 assert.deepEqual(Object.keys(svc.networks),['private']);
 assert.ok(app.NetworkSettings.Networks['ozzyl-billing_private']);
 assert.equal(svc.ports.length,1);
 assert.equal(svc.ports[0].target,8788);
 assert.equal(String(svc.ports[0].published),'18788');
 assert.equal(svc.ports[0].host_ip,'127.0.0.1');
 assert.equal(app.HostConfig.PortBindings['8788/tcp'][0].HostPort,'18788');
 assert.equal(app.HostConfig.PortBindings['8788/tcp'][0].HostIp,'127.0.0.1');
 assert.equal(svc.volumes.length,1);
 assert.equal(svc.volumes[0].source,'/data/pos/ozzyl-billing-private-media');
 assert.equal(svc.volumes[0].target,'/app/product-media');
 assert.ok(app.Mounts.some(x=>x.Source===svc.volumes[0].source&&x.Destination===svc.volumes[0].target));
 const sqlFile='300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql';
 const sqlChecksum=createHash('sha256').update(readFileSync(root+'/sql/'+sqlFile)).digest('hex');
 assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'299');
 assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+sqlFile+"'"),sqlChecksum);
 assert.equal(docker(['run','--rm','--network','none','--entrypoint','sha256sum',
  newImage,'dist/sql/'+sqlFile],45000).split(/\s+/)[0],sqlChecksum);
 const deny=[
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_payment_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_refund_candidate(uuid,uuid)','EXECUTE')"
 ];
 for(const q of deny)assert.equal(sql(q),'f','FINANCE_WRITER_UNSAFE');
 const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs',
  '--require-paired-media'],{cwd:root,env,encoding:'utf8',timeout:16000});
 assert.equal(backup.status,0,'PAIRED_BACKUP_EVIDENCE_MISSING');
 const backupProof=JSON.parse(backup.stdout);
 assert.equal(backupProof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
 assert.equal(backupProof.privateMediaJoinedRestoreEvidence,true);
 assert.ok(Date.now()-Date.parse(backupProof.latestUtc)<12*3600_000);
 const tables=['purchase_receipts','purchase_payables','purchase_supplier_payments',
  'purchase_supplier_returns','purchase_supplier_refund_receipts',
  'gl_journal_entries','gl_journal_source_audit','gl_payment_mapping_revisions'];
 const countRows=()=>tables.map(t=>sql('SELECT count(*) FROM public.'+t));
 const before=countRows();
 const get=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(6500)});
 const ready=async(imageName,max=55)=>{
  for(let i=0;i<max;i++){
   try{
    const x=inspect('ozzyl-billing-app-1');
    if(x.Config.Image===imageName&&x.State.Health?.Status==='healthy'){
     const r=await get('/api/ready');
     if(r.status===200&&(await r.json()).ok===true)return true;
    }
   }catch{}
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
  return false;
 };
 assert.ok(await ready(oldImage,1),'PARENT_API_NOT_READY');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'GL05CB_CONTROLLED_REBASELINE_PREFLIGHT_PASS',
   postgresComposeHashMatch:true,oldAppComposeHashMatch:historicalAppHash===actualAppHash,
   currentContainerRuntimeParity:true,
   envKeys:Object.keys(overrides).length,candidateSourceSha:source,
   backupVerifiedAt:backupProof.latestUtc,financePostingGranted:false,
   schema:299,productionChanged:false}));
 }else{
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'CONCURRENT_APP_CHANGE');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'CONCURRENT_PG_CHANGE');
  let attempted=false;
  stage('PREFLIGHT_VALIDATED_APP_ONLY_READY');
  try{
   attempted=true;
   stage('BEFORE_DOCKER_APP_UP');
   docker([...base,'-f',overlay,'up','-d','--no-deps','--no-build','app'],90000);
   stage('AFTER_DOCKER_APP_UP');
   assert.ok(await ready(newImage,35),'NEW_APP_UNHEALTHY');
   stage('NEW_APP_READY_HEALTHY');
   const deployed=inspect('ozzyl-billing-app-1');
   assert.deepEqual(envMap(deployed.Config.Env),liveEnv,'APP_ENVIRONMENT_DRIFT');
   stage('APP_ENVIRONMENT_EXACT');
   for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt',
    'RestartPolicy','PortBindings','NetworkMode','Tmpfs']){
    assert.ok(isDeepStrictEqual(deployed.HostConfig[k],app.HostConfig[k]),
     'APP_HOST_SETTING_DRIFT_'+k);
   }
   stage('APP_HOSTCONFIG_EXACT');
   assert.deepEqual(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),
    app.Mounts.map(x=>[x.Source,x.Destination,x.RW]));
   stage('APP_MOUNTS_EXACT');
   assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CONTAINER_CHANGED');
   assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'299');
   assert.deepEqual(countRows(),before,'FINANCE_ROW_CHANGE');
   stage('PG_SCHEMA_AND_FINANCE_ROWS_EXACT');
   for(const q of deny)assert.equal(sql(q),'f');
   const shop='44444444-4444-4444-8444-444444444444';
   for(const path of ['/accounting/supplier-ap-receipts',
    '/accounting/all-account-mapping',
     '/accounting/supplier-ap-source-integrity',
     '/accounting/supplier-ap-payment-evidence',
    '/accounting/supplier-ap-reconciliation/55555555-5555-4555-8555-555555555555']){
    assert.equal((await get('/api/shops/'+shop+path)).status,401);
   }
   stage('OWNER_AUTH_NEGATIVE_TESTS_PASS');
   const dealer=await get('/api/public/dealer-program');
   assert.equal(dealer.status,200);
   assert.equal((await dealer.json()).applicationEnabled,false);
   console.log(JSON.stringify({status:'GL05CB_APP_ONLY_RELEASE_PASS',
    image:newImage,sourceSha:source,healthy:true,pgContainerSame:true,
    environmentExact:true,hostSecurityExact:true,financeDataSame:true,
    financialPostingOff:true,rollbackRequired:false}));
  }catch(err){
   stage('FAILURE_TRIGGERED_ROLLBACK');
   let rolledBack=false;
   if(attempted)try{
    docker([...base,'-f',overlay,'-f',rollback,
     'up','-d','--no-deps','--no-build','app'],120000);
    rolledBack=await ready(oldImage,45);
   }catch{}
   console.error(JSON.stringify({status:'GL05CB_RELEASE_ROLLBACK',
    error:String(err.message).slice(0,170),rollbackHealthy:rolledBack}));
   process.exitCode=1;
  }
 }
}finally{
 if(phase==='preflight')try{unlinkSync(temp)}catch{}
}
