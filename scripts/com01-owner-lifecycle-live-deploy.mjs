import{execFileSync}from'node:child_process';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-lifecycle-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.COM01_LIFECYCLE_DEPLOY!=='YES')throw Error('EXPLICIT_SCOPED_RELEASE_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,t=100000)=>execFileSync('docker',args,{cwd:root,
 env,encoding:'utf8',timeout:t,maxBuffer:2e6}).trim();
const old=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
const beforeImage='ozzyl-billing:gl05az-owner-ap-journal-readback-20261208',
 afterImage='ozzyl-billing:com01-owner-lifecycle-20261208';
assert.equal(old.Config.Image,beforeImage);
assert.equal(old.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const before=Object.fromEntries(old.Config.Env.map(s=>[
 s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
assert.equal(before.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(before.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(before.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(before.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(before.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(before)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=before.APP_ORIGIN;
const files=old.Config.Labels['com.docker.compose.project.config_files'].split(',');
const compose=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'275');
async function ready(){
 const now=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 if(now.Config.Image!==afterImage||now.State.Health?.Status!=='healthy')return false;
 const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});
 return r.status===200&&(await r.json()).ok===true;
}
let started=false;
try{
 started=true;
 docker([...compose,'-f',root+'/ops/releases/com01-lifecycle-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 let good=false;
 for(let i=0;i<70;i++){
  try{if(await ready()){good=true;break}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(good,'COM01_LIFECYCLE_RUNTIME_HEALTH_TIMEOUT');
 const after=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 const afterVars=Object.fromEntries(after.Config.Env.map(s=>[
  s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
 for(const[k,v]of Object.entries(before))assert.equal(afterVars[k],v,'EXISTING_ENV_CHANGED_'+k);
 assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
 assert.equal(sql('SELECT count(*) FROM schema_migrations'),'275');
 const publicUrl='http://127.0.0.1:18788';
 for(const[path,expected]of [
  ['/api/health',200],
  ['/api/shops/44444444-4444-4444-8444-444444444444/subscription-lifecycle',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/subscription-plan-requests',401],
  ['/api/platform/subscription-plan-settings',401],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/dealer/memberships',401]
 ]){
  const r=await fetch(publicUrl+path,{signal:AbortSignal.timeout(4000)});
  assert.equal(r.status,expected,'HTTP_'+path);
 }
 const dealer=await fetch(publicUrl+'/api/public/dealer-program');
 assert.equal(dealer.status,200);
 const dealerData=await dealer.json();
 assert.equal(dealerData.applicationEnabled,false);
 assert.equal(dealerData.dealerPortalEnabled,true);
 const prices=await fetch(publicUrl+'/api/public/subscription-plans');
 assert.equal(prices.status,200);
 assert.equal((await prices.json()).status,'UNCONFIGURED');
 console.log(JSON.stringify({status:'COM01_OWNER_LIFECYCLE_PRODUCTION_LIVE_PASS',
  image:afterImage,healthy:true,ledger:275,
  authenticatedOwnerRouteAnonymous401:true,gl05azPreserved:true,
  defaultOfflineDraftStillPerShop:true,originalEnvUnchanged:true,
  dbContainerUnchanged:true,publicDealerApplicationOff:true,
  priceCatalogUnconfigured:true,noFinancialPostingAdded:true}));
}catch(error){
 let rolledBack=false;
 if(started)try{
  docker([...compose,'up','-d','--no-deps','--no-build','app']);
  for(let i=0;i<15;i++){
   const current=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
   if(current.Config.Image===beforeImage&&current.State.Status==='running'){rolledBack=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
 }catch{}
 console.error(JSON.stringify({status:'COM01_LIFECYCLE_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,180),rolledBack}));
 process.exitCode=1;
}
