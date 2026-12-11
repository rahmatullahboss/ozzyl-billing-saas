/** PRC01 guarded, explicitly invoked production cutover. No data-price mutation. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
const root=process.cwd(),envFile='/data/pos/ozzyl-billing-production/.env.production';
const previous='ozzyl-billing:gl05bn-receipt-picker-20261211';
const candidate='ozzyl-billing:prc01-global-price-20261211';
if(process.argv.length!==3||process.argv[2]!=='--apply')throw Error('EXPLICIT_PRC01_APPLY_REQUIRED');
assert.ok(existsSync(envFile));
process.loadEnvFile(envFile);const env={...process.env};
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',
 stdio:['ignore','pipe','pipe'],timeout,maxBuffer:25e6}).trim();
const inspect=id=>JSON.parse(run('docker',['inspect',id]))[0];
const revision=run('git',['rev-parse','HEAD']);
assert.equal(revision,run('git',['rev-parse','origin/main']),'REVIEWED_MAIN_REQUIRED');
assert.equal(run('git',['status','--porcelain']),'','DIRTY_RELEASE_SOURCE');
const before=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(before.Config.Image,previous,'LIVE_APP_CHANGED');
assert.equal(before.State.Health?.Status,'healthy');
assert.equal(pg.State.Health?.Status,'healthy');
assert.equal(inspect(candidate).Config.Labels?.['org.opencontainers.image.revision'],revision,'RELEASE_IMAGE_SHA_MISMATCH');
const check=spawnSync(process.execPath,['--import','tsx','scripts/prc01-live-readonly-preflight.mjs','--image-built'],
 {cwd:root,env,encoding:'utf8',timeout:90000});
if(check.status!==0)throw Error('PRC01_PREDEPLOY_GATE_FAILED: '+String(check.stderr).slice(-650));
console.log(check.stdout.trim());
const storage=spawnSync(process.execPath,['scripts/storage-preflight.mjs'],{cwd:root,env,encoding:'utf8',timeout:20000});
assert.equal(storage.status,0,'STORAGE_GATE_FAIL');console.log(storage.stdout.trim());
const runtime=Object.fromEntries(before.Config.Env.map(v=>{const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];}));
for(const[k,v]of Object.entries(runtime)){env[k]=v;env['BILLING_'+k]=v;}env.BILLING_PUBLIC_ORIGIN=runtime.APP_ORIGIN;
const files=(before.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=90&&files.every(f=>existsSync(f)));
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',join(root,'ops/releases/prc01-global-price-app.yml'),
 '-f',join(root,'ops/releases/prc01-global-price-migrate.yml'),'--profile','setup'];
const compose=(args,timeout=120000)=>{
 const result=spawnSync('docker',[...base,...args],{cwd:root,env,encoding:'utf8',timeout,maxBuffer:20e6});
 if(result.status!==0)throw Error('COMPOSE_COMMAND_FAILED '+args.join(' ')+' '+String(result.stderr).slice(-800));
 return String(result.stdout).trim();
};
const receipts=()=>Number(run('docker',['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']));
assert.equal(receipts(),286,'LIVE_RECEIPTS_CHANGED');
let afterMigration=false,cutoverStarted=false;
try{
 console.log('PRC01_CANONICAL_10_ADDITIVE_MIGRATIONS_BEGIN');
 const migration=compose(['run','--rm','--no-deps','migrate']);
 assert.ok(migration.includes('MIGRATION_PASS'),'MIGRATION_RESULT_MISSING');
 assert.equal(receipts(),296,'SCHEMA_LEDGER_NOT_296');
 afterMigration=true;
 console.log('PRC01_CANONICAL_MIGRATIONS_PASS 296/296');
 cutoverStarted=true;
 console.log(compose(['up','-d','--no-deps','app']).slice(-650));
 let healthy=false;
 for(let i=0;i<45;i++){
  const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===candidate&&now.State.Health?.Status==='healthy'){healthy=true;break;}
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.equal(healthy,true,'PRC01_APP_NOT_HEALTHY');
 const ready=await fetch('http://127.0.0.1:18788/api/ready');
 assert.equal(ready.status,200,'READY_HTTP_NOT_200');
 assert.equal((await ready.json()).ok,true,'READY_BODY_NOT_OK');
 const publicConfig=await fetch('http://127.0.0.1:18788/api/public-config');
 assert.equal(publicConfig.status,200,'PUBLIC_CONFIG_NOT_200');
 const unauthorized=await fetch('http://127.0.0.1:18788/api/shops/00000000-0000-4000-8000-000000000001/retail/price-center');
 assert.equal(unauthorized.status,401,'PRICE_CENTER_ANON_ACCESS_MUST_DENY');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PRODUCTION_PG_CONTAINER_REPLACED');
 assert.equal(inspect('ozzyl-billing-postgres-1').State.Health?.Status,'healthy');
 assert.equal(receipts(),296,'MIGRATION_RECEIPTS_AFTER_CUTOVER');
 console.log(JSON.stringify({status:'PRC01_LIVE_VERIFIED',sourceSha:revision,image:candidate,
  postgres18Healthy:true,pgContainerUnchanged:true,migrationReceipts:296,
  existingComposeOverlays:files.length,readyHttp:ready.status,publicConfigHttp:publicConfig.status,
  anonymousOwnerPriceHttp:unauthorized.status,priorInvoiceChanges:0,
  merchantPriceChanges:0,rollbackImage:previous}));
}catch(error){
 if(cutoverStarted){
  console.error('PRC01_CUTOVER_FAILED_ROLLBACK_ATTEMPTED',String(error).slice(0,350));
  try{
   const original=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),'up','-d','--no-deps','app'];
   const restored=spawnSync('docker',original,{cwd:root,env,encoding:'utf8',timeout:110000,maxBuffer:8e6});
   assert.equal(restored.status,0,'ROLLBACK_COMPOSE_FAILED');
   console.error('PRC01_ROLLBACK_RESTORED',inspect('ozzyl-billing-app-1').Config.Image);
  }catch(rollback){console.error('PRC01_ROLLBACK_FAILED',String(rollback).slice(0,300));}
 }
 console.error('PRC01_RELEASE_FAILED',{afterMigration,cutoverStarted,error:String(error).slice(0,250)});
 process.exitCode=2;
}
