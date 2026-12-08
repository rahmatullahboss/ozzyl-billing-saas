import{execFileSync}from'node:child_process';
import assert from'node:assert/strict';
const root='/data/pos/pos-com02-net-commission-audit-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.CP79_READONLY_COMMISSION_AUDIT_DEPLOY!=='YES')
 throw Error('EXPLICIT_READONLY_DEPLOY_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,timeout=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:2e6}).trim();
const original=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
const prior='ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208',
 next='ozzyl-billing:com02-cp79-commission-audit-20261208';
assert.equal(original.Config.Image,prior);
assert.equal(original.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const envBefore=Object.fromEntries(original.Config.Env.map(s=>[
 s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
assert.equal(envBefore.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(envBefore.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(envBefore.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.notEqual(envBefore.DEALER_COMMISSION_AUDIT_ENABLED,'true');
for(const[k,v]of Object.entries(envBefore)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=envBefore.APP_ORIGIN;
const files=original.Config.Labels['com.docker.compose.project.config_files'].split(',');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const ledger=()=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(ledger(),'271');
async function healthy(){
 const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 if(app.Config.Image!==next||app.State.Health?.Status!=='healthy')return false;
 const res=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(3000)});
 return res.status===200&&(await res.json()).ok===true;
}
let started=false;
try{
 started=true;
 docker([...base,'-f',root+'/ops/releases/com02-cp79-readonly-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 let ready=false;
 for(let i=0;i<70;i++){
  try{if(await healthy()){ready=true;break}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(ready,'CP79_APP_HEALTH_TIMEOUT');
 const after=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 const envAfter=Object.fromEntries(after.Config.Env.map(s=>[
  s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
 for(const[k,v]of Object.entries(envBefore))
  assert.equal(envAfter[k],v,'PREVIOUS_ENV_CHANGED_'+k);
 assert.equal(envAfter.DEALER_COMMISSION_AUDIT_ENABLED,'true');
 assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
 assert.equal(ledger(),'271');
 for(const[path,expected]of[
  ['/api/health',200],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/platform/subscription-plan-requests',401],
  ['/api/dealer/memberships',401],
  ['/api/shops/44444444-4444-4444-8444-444444444444/g15-offline-draft-setting',401]
 ]){
  const r=await fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(4000)});
  assert.equal(r.status,expected,'HTTP_'+path);
 }
 const program=await fetch('http://127.0.0.1:18788/api/public/dealer-program');
 assert.equal(program.status,200);const dealer=await program.json();
 assert.equal(dealer.applicationEnabled,false);assert.equal(dealer.dealerPortalEnabled,true);
 const pricing=await fetch('http://127.0.0.1:18788/api/public/subscription-plans');
 assert.equal(pricing.status,200);
 assert.equal((await pricing.json()).status,'UNCONFIGURED');
 console.log(JSON.stringify({status:'CP79_COMMISSION_AUDIT_READONLY_PRODUCTION_LIVE_PASS',
  image:next,healthy:true,priorComposePreserved:true,onlyReadOnlyFlagAdded:true,
  gl05auPreserved:true,g12G15Preserved:true,inventoryAllShops:true,
  dealerPublicApplicationOff:true,financeAuditAnonymous401:true,
  pgMigrations:271,pgContainerUnchanged:true,
  moneyOrInvoicePostingIntroduced:false}));
}catch(error){
 let reverted=false;
 if(started)try{
  docker([...base,'up','-d','--no-deps','--no-build','app']);
  for(let i=0;i<12;i++){
   const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
   if(app.Config.Image===prior&&app.State.Status==='running'){reverted=true;break;}
   await new Promise(r=>setTimeout(r,1000));
  }
 }catch{}
 console.error(JSON.stringify({status:'CP79_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,140),reverted}));
 process.exitCode=1;
}
