import{execFileSync}from'node:child_process';
import assert from'node:assert/strict';
const root='/data/pos/pos-offline-safe-draft-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.OFF01_G15_SHOP_OPTIN_DEPLOY!=='YES')
 throw Error('EXPLICIT_PRODUCTION_DEPLOY_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,timeout=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:2e6}).trim();
const previous=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
const oldImage='ozzyl-billing:gl05av-owner-ap-review-20261208',
 newImage='ozzyl-billing:off01-g15-shop-optin-20261208';
assert.equal(previous.Config.Image,oldImage);
assert.equal(previous.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const oldEnv=Object.fromEntries(previous.Config.Env.map(v=>[
 v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
assert.equal(oldEnv.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(oldEnv.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(oldEnv.OZZYL_G12_HOLD_ENABLED,'true');
assert.notEqual(oldEnv.OZZYL_G15_OFFLINE_ENABLED,'true');
for(const[k,v]of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
const files=previous.Config.Labels['com.docker.compose.project.config_files'].split(',');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
assert.equal(docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']),'271');
async function healthy(){
 const now=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 if(now.Config.Image!==newImage||now.State.Health?.Status!=='healthy')return false;
 const response=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(3000)});
 return response.status===200&&(await response.json()).ok===true;
}
let started=false;
try{
 started=true;
 docker([...base,'-f',root+'/ops/releases/off01-g15-optin-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 let ready=false;
 for(let i=0;i<70;i++){
  try{if(await healthy()){ready=true;break;}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(ready,'OFF01_OPTIN_RUNTIME_NOT_HEALTHY');
 const running=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 const liveEnv=Object.fromEntries(running.Config.Env.map(v=>[
  v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
 for(const[k,v]of Object.entries(oldEnv))
  assert.equal(liveEnv[k],v,'PREVIOUS_ENV_CHANGED_'+k);
 assert.equal(liveEnv.OZZYL_G12_HOLD_ENABLED,'true');
 assert.equal(liveEnv.OZZYL_G15_OFFLINE_ENABLED,'true');
 assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
 const baseUrl='http://127.0.0.1:18788';
 for(const[path,expected]of[
  ['/api/health',200],['/api/dealer/memberships',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/g15-offline-draft-setting',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/held-carts',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/held-carts/reconnect-products?ids=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',401]
 ]){
  const r=await fetch(baseUrl+path,{signal:AbortSignal.timeout(4000)});
  assert.equal(r.status,expected,'HTTP_'+path);
 }
 const dealer=await fetch(baseUrl+'/api/public/dealer-program');
 assert.equal(dealer.status,200);
 const program=await dealer.json();
 assert.equal(program.applicationEnabled,false);
 assert.equal(program.dealerPortalEnabled,true);
 const published=await fetch(baseUrl+'/api/public/subscription-plans');
 assert.equal(published.status,200);
 assert.equal((await published.json()).status,'UNCONFIGURED');
 const rows=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
  '-U','ozzyl_owner','-d','ozzyl_billing','-c',
  'SELECT count(*) FROM shop_g15_draft_preferences']);
 assert.equal(rows,'0');
 console.log(JSON.stringify({status:'OFF01_G15_SHOP_OPTIN_PRODUCTION_LIVE_PASS',
  image:newImage,healthy:true,ledger:271,
  g12HeldCartNonfinancialEnabled:true,g15OptInInfrastructureEnabled:true,
  shopPoliciesDefaultOff:true,privateAnonymousDenied:true,
  dealerPublicApplicationOff:true,sourceGl05Preserved:true,
  otherEnvironmentUnchanged:true,postgresContainerUnchanged:true,
  moneyOrInvoiceWritten:false}));
}catch(e){
 let reverted=false;
 if(started){try{
  docker([...base,'up','-d','--no-deps','--no-build','app']);
  for(let i=0;i<15;i++){
   const now=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
   if(now.Config.Image===oldImage&&now.State.Status==='running'){reverted=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
 }catch{}}
 console.error(JSON.stringify({status:'OFF01_G15_RELEASE_HOLD',
  reason:String(e?.message??e).slice(0,150),reverted}));
 process.exitCode=1;
}
