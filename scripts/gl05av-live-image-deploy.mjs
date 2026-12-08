/** GL05AV image-only release. One Compose service only; exact COM02 rollback. */
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const root='/data/pos/pos-gl05av-main-release-qa-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldTag='ozzyl-billing:com02-public-intake-guard-20261208';
const newTag='ozzyl-billing:gl05av-owner-ap-review-20261208';
const overlay=root+'/ops/releases/gl05av-readonly-app.yml';
if(!existsSync(envFile)||!existsSync(overlay))throw Error('GL05AV_RELEASE_SOURCE_UNAVAILABLE');
process.loadEnvFile(envFile);
if(process.env.GL05AV_IMAGE_RELEASE!=='YES')
 throw Error('GL05AV_EXPLICIT_IMAGE_RELEASE_FLAG_REQUIRED');
const runPreflight=execFileSync(process.execPath,[root+'/scripts/gl05av-live-image-preflight.mjs'],
 {cwd:root,env:{...process.env},encoding:'utf8',timeout:65000,maxBuffer:2e6});
assert.match(runPreflight,/GL05AV_SCOPED_PREDEPLOY_PREFLIGHT_PASS/);
const env={...process.env};
const docker=(args,timeout=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:8e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],30000))[0];
const before=inspect('ozzyl-billing-app-1');
const db=inspect('ozzyl-billing-postgres-1');
assert.equal(before.Config.Image,oldTag);
assert.equal(before.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries(before.Config.Env.map(v=>{
 const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];
}));
for(const [key,value] of Object.entries(vars)){env[key]=value;env['BILLING_'+key]=value;}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=before.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=72&&files.every(f=>existsSync(f)));
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const currentSchema=()=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(currentSchema(),'270');
const url='http://127.0.0.1:18788';
const get=async path=>fetch(url+path,{signal:AbortSignal.timeout(4000)});
const programBefore=await get('/api/public/dealer-program');
assert.equal(programBefore.status,200);
const programBeforeBody=await programBefore.json();
assert.equal(programBeforeBody.applicationEnabled,false);
async function readyFor(tag,count=65){
 for(let i=0;i<count;i++){
  try{
   const a=inspect('ozzyl-billing-app-1');
   if(a.Config.Image===tag&&a.State.Health?.Status==='healthy'){
    const response=await get('/api/ready');
    if(response.status===200&&(await response.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 return false;
}
let started=false;
try{
 // Prevent stale preflight from changing an app replaced by another operator.
 assert.equal(inspect('ozzyl-billing-app-1').Id,before.Id,'CONCURRENT_APP_REPLACEMENT');
 started=true;
 docker([...base,'-f',overlay,'up','-d','--no-deps','--no-build','app'],90000);
 assert.ok(await readyFor(newTag),'GL05AV_NEW_APP_NOT_HEALTHY');
 const after=inspect('ozzyl-billing-app-1');
 const afterVars=Object.fromEntries(after.Config.Env.map(v=>{
  const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];
 }));
 assert.equal(after.Config.Image,newTag);
 assert.deepEqual(afterVars,vars,'PRODUCTION_RUNTIME_ENV_CHANGED');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'PG_CONTAINER_REPLACED');
 assert.equal(currentSchema(),'270','MIGRATION_LEDGER_CHANGED');
 for(const [path,code] of [
  ['/api/health',200],
  ['/api/dealer/memberships',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/platform/subscription-plan-settings',401],
  ['/api/shops/00000000-0000-4000-8000-000000000001/accounting/inventory-asset-parity',401]
 ]){
  const r=await get(path);
  assert.equal(r.status,code,'UNEXPECTED_RESPONSE_'+path);
 }
 const program=await get('/api/public/dealer-program');
 assert.equal(program.status,200);
 const info=await program.json();
 assert.equal(info.applicationEnabled,false);
 assert.equal(info.dealerPortalEnabled,programBeforeBody.dealerPortalEnabled);
 assert.equal(vars.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
 assert.equal(vars.ENABLE_G07_CYCLE_COUNT,'true');
 assert.equal(vars.ENABLE_G08_PRODUCT_VARIANTS,'true');
 console.log(JSON.stringify({
  status:'GL05AV_OWNER_READONLY_IMAGE_RELEASE_PASS',
  image:newTag,healthy:true,appImageOnly:true,
  priorComposeOverlays:files.length,pgContainerUnchanged:true,
  ledgerEntries:270,environmentUnchanged:true,
  g07:true,g08:true,com02PublicApplicationEnabled:false,
  anonymousAccountingDenied:true,releaseScriptMerchantWrites:0
 }));
}catch(error){
 let rolledBack=false;
 if(started){
  try{
   const now=inspect('ozzyl-billing-app-1');
   if(now.Config.Image===newTag){
    docker([...base,'up','-d','--no-deps','--no-build','app'],90000);
    rolledBack=await readyFor(oldTag,25);
   }else if(now.Id===before.Id)rolledBack=true;
  }catch{}
 }
 console.error(JSON.stringify({status:'GL05AV_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,180),
  rolledBack,appServiceOnly:true}));
 process.exitCode=1;
}
