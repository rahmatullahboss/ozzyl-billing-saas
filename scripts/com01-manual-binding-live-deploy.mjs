import{execFileSync}from'node:child_process';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-source-binding-release-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.COM01_MANUAL_BINDING_RELEASE!=='YES')
 throw Error('EXPLICIT_SCOPED_APP_RELEASE_REQUIRED');
const env={...process.env};
const run=(args,t=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout:t,maxBuffer:3e6}).trim();
const previous=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
const oldImage='ozzyl-billing:gl05bb-journal-receipt-digest-20261208',
 newImage='ozzyl-billing:com01-manual-receipt-binding-20261208';
assert.equal(previous.Config.Image,oldImage);
assert.equal(previous.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const originalEnv=Object.fromEntries(previous.Config.Env.map(v=>[
 v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
assert.equal(originalEnv.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(originalEnv.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(originalEnv.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(originalEnv.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(originalEnv.COM01_MANUAL_SOURCE_BINDING_ENABLED,'true');
for(const[k,v]of Object.entries(originalEnv)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=originalEnv.APP_ORIGIN;
const files=previous.Config.Labels['com.docker.compose.project.config_files'].split(',');
const compose=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const sql=q=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'279');
async function ready(){
 const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
 if(app.Config.Image!==newImage||app.State.Health?.Status!=='healthy')return false;
 const resp=await fetch('http://127.0.0.1:18788/api/ready',{
  signal:AbortSignal.timeout(4500)});
 return resp.status===200&&(await resp.json()).ok===true;
}
let changed=false;
try{
 changed=true;
 run([...compose,'-f',root+'/ops/releases/com01-manual-binding-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 let good=false;
 for(let i=0;i<75;i++){
  try{if(await ready()){good=true;break;}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(good,'COM01_BINDING_APP_UNHEALTHY');
 const current=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
 const nowEnv=Object.fromEntries(current.Config.Env.map(v=>[
  v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
 for(const[k,v]of Object.entries(originalEnv))assert.equal(nowEnv[k],v,'RUNTIME_ENV_CHANGED_'+k);
 assert.notEqual(nowEnv.COM01_MANUAL_SOURCE_BINDING_ENABLED,'true');
 assert.equal(JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
 assert.equal(sql('SELECT count(*) FROM schema_migrations'),'279');
 for(const[path,code]of[
  ['/api/health',200],
  ['/api/platform/subscription-manual-receipt-links',401],
  ['/api/platform/subscription-renewal-evidence',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/platform/subscription-plan-settings',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/subscription-lifecycle',401],
  ['/api/dealer/memberships',401]
 ]){
  const r=await fetch('http://127.0.0.1:18788'+path,{
   signal:AbortSignal.timeout(5000)});
  assert.equal(r.status,code,'HTTP_'+path);
 }
 const candidate=await fetch('http://127.0.0.1:18788/api/public/dealer-program');
 assert.equal(candidate.status,200);
 const d=await candidate.json();
 assert.equal(d.applicationEnabled,false);assert.equal(d.dealerPortalEnabled,true);
 const plan=await fetch('http://127.0.0.1:18788/api/public/subscription-plans');
 assert.equal(plan.status,200);
 assert.equal((await plan.json()).status,'UNCONFIGURED');
 assert.equal(sql('SELECT count(*) FROM public.platform_subscription_manual_receipt_links'),'0');
 console.log(JSON.stringify({status:'COM01_MANUAL_BINDING_DEFAULT_OFF_PRODUCTION_PASS',
  image:newImage,healthy:true,ledger:279,originalEnvsPreserved:true,
  postgresUnchanged:true,sourceBindingPostDefaultOff:true,
  gl05bbPreserved:true,inventoryAndG15Preserved:true,
  financeLinkPrivate401:true,publicDealerApplicationOff:true,
  subscriptionPricesUnconfigured:true,sourceLinks:0,noFinancialPosting:true}));
}catch(error){
 let reverted=false;
 if(changed)try{
  run([...compose,'up','-d','--no-deps','--no-build','app']);
  for(let i=0;i<15;i++){
   const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
   if(app.Config.Image===oldImage&&app.State.Status==='running'){reverted=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
 }catch{}
 console.error(JSON.stringify({status:'COM01_SOURCE_BINDING_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,180),reverted}));
 process.exitCode=1;
}
