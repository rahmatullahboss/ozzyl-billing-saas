/** GL05BD: app image-only cutover with rollback to exact healthy GL05BC image. */
import{execFileSync}from'node:child_process';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05bd-release-20261209';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const beforeImage='ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209';
const afterImage='ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209';
process.loadEnvFile(envFile);
if(process.env.GL05BD_APP_RELEASE!=='YES')
 throw Error('GL05BD_EXPLICIT_APP_RELEASE_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,timeout=95000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:13e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],25000))[0];
const old=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(old.Config.Image,beforeImage,'GL05BD_PARENT_APP_CHANGED');
assert.equal(old.State.Health?.Status,'healthy','GL05BD_BASE_APP_NOT_HEALTHY');
assert.equal(pg.State.Health?.Status,'healthy');
const vars=Object.fromEntries(old.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],25000);
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'281');
const file='295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql';
const digest=createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+file+"'"),digest);
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)','EXECUTE')"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
const files=old.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=81);
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=ext=>JSON.parse(docker([...base,...ext,'--profile','setup','config','--format','json'],70000));
const original=config([]);
const desired=config(['-f',root+'/ops/releases/gl05bd-app.yml']);
const expected=structuredClone(original);expected.services.app.image=afterImage;
assert.ok(isDeepStrictEqual(desired,expected),'GL05BD_UNRELATED_COMPOSE_DIFF');
const endpoint=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(4200)});
async function checkHealth(image,attempts=70){
 for(let i=0;i<attempts;i++){
  try{
   const a=inspect('ozzyl-billing-app-1');
   if(a.Config.Image===image&&a.State.Health?.Status==='healthy'){
    const r=await endpoint('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 return false;
}
let attempted=false;
try{
 attempted=true;
 docker([...base,'-f',root+'/ops/releases/gl05bd-app.yml','up','-d',
  '--no-deps','--no-build','app'],100000);
 assert.ok(await checkHealth(afterImage),'GL05BD_APP_HEALTH_TIMEOUT');
 const now=inspect('ozzyl-billing-app-1');
 const nowVars=Object.fromEntries(now.Config.Env.map(x=>{
  const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
 }));
 assert.deepEqual(nowVars,vars,'GL05BD_PARENT_ENV_DRIFT');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'GL05BD_POSTGRES_RECREATED');
 assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'281');
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
 const shop='44444444-4444-4444-8444-444444444444';
 const receipt='55555555-5555-4555-8555-555555555555';
 for(const [path,status]of [
  ['/api/shops/'+shop+'/accounting/grn-ap-journal/'+receipt,401],
  ['/api/shops/'+shop+'/accounting/inventory-asset-parity',401],
  ['/api/shops/'+shop+'/accounting/all-account-mapping',401]
 ]){
  const res=await endpoint(path);
  assert.equal(res.status,status,'GL05BD_OWNER_AUTH_ROUTE_DRIFT_'+path);
 }
 const main=await endpoint('/');assert.equal(main.status,200);
 const dealer=await endpoint('/api/public/dealer-program');
 assert.equal(dealer.status,200);
 const policy=await dealer.json();
 assert.equal(policy.applicationEnabled,false);
 console.log(JSON.stringify({status:'GL05BD_OWNER_RETURN_COST_APP_RELEASE_PASS',
  image:afterImage,healthy:true,canonicalMigrations:281,
  inheritedComposeOverlays:files.length,appImageOnly:true,
  previousEnvironmentPreserved:true,com01AndOtherFlagsPreserved:true,
  postgresContainerUnchanged:true,
  ownerReadbackAnonymousDenied:true,financialPostingStillDenied:true,
  publicDealerApplicationStillOff:true,productionJournalPostingCalls:0,
  rollbackRequired:false}));
}catch(e){
 let recovered=false;
 if(attempted)try{
  const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===afterImage){
   docker([...base,'up','-d','--no-deps','--no-build','app'],85000);
   recovered=await checkHealth(beforeImage,40);
  }else if(now.Id===old.Id)recovered=true;
 }catch{}
 console.error(JSON.stringify({status:'GL05BD_APP_RELEASE_HOLD',
  error:String(e?.message??e).slice(0,250),appRollbackHealthy:recovered,
  schema281RemainsForwardOnly:true}));
 process.exitCode=1;
}
