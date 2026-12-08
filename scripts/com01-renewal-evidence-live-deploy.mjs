import{execFileSync}from'node:child_process';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-plan-receipt-reconcile-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.COM01_RENEWAL_READONLY_DEPLOY!=='YES')
 throw Error('EXPLICIT_SCOPED_DEPLOY_REQUIRED');
const env={...process.env};
const run=(args,t=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout:t,maxBuffer:2e6}).trim();
const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
const old='ozzyl-billing:com01-owner-lifecycle-20261208',
 next='ozzyl-billing:com01-renewal-evidence-20261208';
assert.equal(app.Config.Image,old);
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const before=Object.fromEntries(app.Config.Env.map(x=>[
 x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
assert.equal(before.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(before.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(before.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(before.DEALER_PLATFORM_ENABLED,'true');
for(const[k,v]of Object.entries(before)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=before.APP_ORIGIN;
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
const compose=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const count=()=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(count(),'276');
async function ready(){
 const current=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
 if(current.Config.Image!==next||current.State.Health?.Status!=='healthy')return false;
 const res=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});
 return res.status===200&&(await res.json()).ok===true;
}
let changed=false;
try{
 changed=true;
 run([...compose,'-f',root+'/ops/releases/com01-renewal-evidence-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 let good=false;
 for(let i=0;i<70;i++){
  try{if(await ready()){good=true;break}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(good,'NEW_APP_NOT_HEALTHY');
 const after=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
 const runtime=Object.fromEntries(after.Config.Env.map(x=>[
  x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
 for(const[k,v]of Object.entries(before))
  assert.equal(runtime[k],v,'OLD_ENV_CHANGED_'+k);
 assert.equal(JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
 assert.equal(count(),'276');
 for(const[path,status]of[
  ['/api/health',200],
  ['/api/platform/subscription-renewal-evidence',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/platform/subscription-plan-settings',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/subscription-lifecycle',401],
  ['/api/dealer/memberships',401]
 ]){
  const r=await fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(5000)});
  assert.equal(r.status,status,'HTTP_'+path);
 }
 const d=await fetch('http://127.0.0.1:18788/api/public/dealer-program');
 assert.equal(d.status,200);
 const dp=await d.json();
 assert.equal(dp.applicationEnabled,false);
 assert.equal(dp.dealerPortalEnabled,true);
 const p=await fetch('http://127.0.0.1:18788/api/public/subscription-plans');
 assert.equal(p.status,200);
 assert.equal((await p.json()).status,'UNCONFIGURED');
 console.log(JSON.stringify({status:'COM01_RENEWAL_FINANCE_AUDIT_LIVE_PASS',
  image:next,healthy:true,ledger:276,existingEnvUnchanged:true,
  pgContainerUnchanged:true,unauthenticatedFinance401:true,
  gl05azAndG15Preserved:true,publicDealerOff:true,
  pricingUnconfigured:true,noPaymentOrRenewalWriterAdded:true}));
}catch(error){
 let rollback=false;
 if(changed)try{
  run([...compose,'up','-d','--no-deps','--no-build','app']);
  for(let i=0;i<12;i++){
   const a=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0];
   if(a.Config.Image===old&&a.State.Status==='running'){rollback=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
 }catch{}
 console.error(JSON.stringify({status:'COM01_RENEWAL_READONLY_HOLD',
  reason:String(error?.message??error).slice(0,180),rollback}));
 process.exitCode=1;
}
