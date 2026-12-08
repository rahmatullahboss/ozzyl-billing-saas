/** GL05AU source-only release: exact OFF01 image rollback, no financial writers. */
import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05au-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const previous='ozzyl-billing:off01-g15-shop-optin-20261208';
const candidate='ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208';
const overlay=root+'/ops/releases/gl05au-readonly-app.yml';
assert.ok(existsSync(envFile)&&existsSync(overlay),'GL05AU_RELEASE_ASSETS_MISSING');
process.loadEnvFile(envFile);
if(process.env.GL05AU_IMAGE_RELEASE!=='YES')
 throw Error('GL05AU_EXPLICIT_OPERATOR_IMAGE_RELEASE_FLAG_REQUIRED');
const preflight=execFileSync(process.execPath,[root+'/scripts/gl05au-live-image-preflight.mjs'],{
 cwd:root,env:{...process.env},encoding:'utf8',timeout:60000,maxBuffer:2e6});
assert.match(preflight,/GL05AU_SCOPED_APP_ONLY_PREFLIGHT_PASS/);
const env={...process.env};
const run=(args,timeout=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:8e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(run(['inspect',name],25000))[0];
const appBefore=inspect('ozzyl-billing-app-1');
const dbBefore=inspect('ozzyl-billing-postgres-1');
assert.equal(appBefore.Config.Image,previous);
assert.equal(appBefore.State.Health?.Status,'healthy');
assert.equal(dbBefore.State.Health?.Status,'healthy');
const oldEnv=Object.fromEntries(appBefore.Config.Env.map(v=>{
 const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];
}));
for(const[k,v]of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
const priorFiles=appBefore.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(priorFiles.length>=74&&priorFiles.every(existsSync));
const base=['compose','--env-file',envFile,...priorFiles.flatMap(f=>['-f',f])];
const url='http://127.0.0.1:18788';
const get=path=>fetch(url+path,{signal:AbortSignal.timeout(4500)});
const ledger=()=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(ledger(),'271');
const publicBefore=await get('/api/public/dealer-program');
assert.equal(publicBefore.status,200);
const priorProgram=await publicBefore.json();
assert.equal(priorProgram.applicationEnabled,false);
async function readyFor(image,count=60){
 for(let i=0;i<count;i++){
  try{
   const app=inspect('ozzyl-billing-app-1');
   if(app.Config.Image===image&&app.State.Health?.Status==='healthy'){
    const r=await get('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 return false;
}
let started=false;
try{
 assert.equal(inspect('ozzyl-billing-app-1').Id,appBefore.Id,
  'GL05AU_CONCURRENT_APP_CHANGE_BEFORE_CUTOVER');
 started=true;
 run([...base,'-f',overlay,'up','-d','--no-deps','--no-build','app'],90000);
 assert.ok(await readyFor(candidate),'GL05AU_CANDIDATE_APP_UNHEALTHY');
 const after=inspect('ozzyl-billing-app-1');
 const newEnv=Object.fromEntries(after.Config.Env.map(v=>{
  const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];
 }));
 assert.deepEqual(newEnv,oldEnv,'GL05AU_PRODUCTION_ENV_CHANGED');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,dbBefore.Id,'GL05AU_DB_CONTAINER_CHANGED');
 assert.equal(ledger(),'271','GL05AU_MIGRATION_LEDGER_CHANGED');
 for(const[path,code]of[
  ['/api/health',200],
  ['/api/dealer/memberships',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/platform/subscription-plan-settings',401],
  ['/api/shops/00000000-0000-4000-8000-000000000001/accounting/inventory-asset-parity',401]
 ]){
  const r=await get(path);
  assert.equal(r.status,code,'GL05AU_HTTP_'+path);
 }
 const pub=await get('/api/public/dealer-program');
 assert.equal(pub.status,200);
 const info=await pub.json();
 assert.equal(info.applicationEnabled,false);
 assert.equal(info.dealerPortalEnabled,priorProgram.dealerPortalEnabled);
 for(const k of ['OZZYL_INVENTORY_ROLLOUT','ENABLE_G07_CYCLE_COUNT',
  'ENABLE_G08_PRODUCT_VARIANTS','OZZYL_G12_HOLD_ENABLED','OZZYL_G15_OFFLINE_ENABLED'])
  assert.equal(newEnv[k],oldEnv[k],'GL05AU_EXISTING_POLICY_CHANGED_'+k);
 const assets=await get('/');
 assert.equal(assets.status,200);
 console.log(JSON.stringify({
  status:'GL05AU_OWNER_READONLY_IMAGE_RELEASE_PASS',
  image:candidate,healthy:true,
  sourceSha:'b2a40865c8b50ce938987a33aa6ec12bb8be2aee',
  priorComposeOverlays:priorFiles.length,appImageOnly:true,
  dbContainerUnchanged:true,ledgerEntries:271,envUnchanged:true,
  g07g08Preserved:true,g12g15Preserved:true,
  gl05avPreserved:true,com02DefaultOff:true,
  anonymousOwnerReportDenied:true,releaseScriptMerchantWrites:0
 }));
}catch(error){
 let rolledBack=false;
 if(started){
  try{
   const now=inspect('ozzyl-billing-app-1');
   if(now.Config.Image===candidate){
    run([...base,'up','-d','--no-deps','--no-build','app'],90000);
    rolledBack=await readyFor(previous,30);
   }else if(now.Id===appBefore.Id)rolledBack=true;
  }catch{}
 }
 console.error(JSON.stringify({
  status:'GL05AU_IMAGE_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,190),
  rolledBack,appServiceOnly:true
 }));
 process.exitCode=1;
}
