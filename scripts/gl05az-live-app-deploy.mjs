/** GL05AZ image-only readback deployment; scoped app rollback, NO journal writes. */
import{execFileSync}from'node:child_process';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05az-release-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production',
 prior='ozzyl-billing:gl05ax-owner-ap-config-only-20261208',
 next='ozzyl-billing:gl05az-owner-ap-journal-readback-20261208';
process.loadEnvFile(envFile);
if(process.env.GL05AZ_APP_RELEASE!=='YES')
 throw Error('GL05AZ_APP_EXPLICIT_RELEASE_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,timeout=100000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:12e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],30000))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,prior,'GL05AZ_PREVIOUS_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'274');
const file='288_gl_grn_ap_journal_readback_readonly.sql';
const checksum=createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+file+"'"),checksum);
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=78);
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json'],75000));
const current=config([]),update=config(['-f',root+'/ops/releases/gl05az-readback-app.yml']);
const expected=structuredClone(current);expected.services.app.image=next;
assert.ok(isDeepStrictEqual(update,expected),'GL05AZ_APP_COMPOSE_EXTRA_DIFF');
async function http(path){
 return fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(4500)});
}
async function healthy(image,count=65){
 for(let i=0;i<count;i++){
  try{
   const a=inspect('ozzyl-billing-app-1');
   if(a.Config.Image===image&&a.State.Health?.Status==='healthy'){
    const r=await http('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 return false;
}
let started=false;
try{
 assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id);
 started=true;
 docker([...base,'-f',root+'/ops/releases/gl05az-readback-app.yml',
  'up','-d','--no-deps','--no-build','app']);
 assert.ok(await healthy(next),'GL05AZ_APP_HEALTH_TIMEOUT');
 const live=inspect('ozzyl-billing-app-1');
 const nowEnv=Object.fromEntries(live.Config.Env.map(x=>{
  const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
 }));
 assert.deepEqual(nowEnv,vars,'GL05AZ_ENV_CHANGED');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id);
 assert.equal(sql('SELECT count(*) FROM schema_migrations'),'274');
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
 const denyUuid='44444444-4444-4444-8444-444444444444';
 const receiptUuid='55555555-5555-4555-8555-555555555555';
 for(const [path,status] of [
  ['/api/health',200],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/dealer/memberships',401],
  ['/api/shops/'+denyUuid+'/accounting/grn-ap-journal/'+receiptUuid,401],
  ['/api/shops/'+denyUuid+'/accounting/inventory-asset-parity',401],
  ['/api/shops/'+denyUuid+'/g15-offline-draft-setting',401]
 ]){
  const r=await http(path);assert.equal(r.status,status,'GL05AZ_HTTP_'+path);
 }
 const dealer=await http('/api/public/dealer-program');
 assert.equal(dealer.status,200);
 const policy=await dealer.json();
 assert.equal(policy.applicationEnabled,false);
 assert.equal(policy.dealerPortalEnabled,true);
 const plans=await http('/api/public/subscription-plans');
 assert.equal(plans.status,200);
 assert.equal((await plans.json()).status,'UNCONFIGURED');
 const page=await http('/');assert.equal(page.status,200);
 console.log(JSON.stringify({status:'GL05AZ_OWNER_READBACK_APP_RELEASE_PASS',
  image:next,healthy:true,migrationReceipts:274,
  previousComposeOverlays:files.length,appImageOnly:true,
  previousEnvPreserved:true,pgContainerUnchanged:true,
  cp79AndG07G08G12G15Preserved:true,
  ownerReadbackAnonymous401:true,financialPostingStillDenied:true,
  publicDealerApplicationsStillOff:true,
  journalPostingCalls:0,rollbackRequired:false}));
}catch(error){
 let reverted=false;
 if(started)try{
  const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===next){
   docker([...base,'up','-d','--no-deps','--no-build','app']);
   reverted=await healthy(prior,35);
  }else if(now.Id===app.Id)reverted=true;
 }catch{}
 console.error(JSON.stringify({status:'GL05AZ_READBACK_APP_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,240),
  appRollbackHealthy:reverted,forwardOnlySchema274Remains:true}));
 process.exitCode=1;
}
