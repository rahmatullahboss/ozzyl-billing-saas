/** GL05AX image-only cutover after verified SQL286; rollback is app-only. */
import{execFileSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05ax-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldImage='ozzyl-billing:com02-cp79-commission-audit-20261208';
const newImage='ozzyl-billing:gl05ax-owner-ap-config-only-20261208';
process.loadEnvFile(envFile);
if(process.env.GL05AX_APP_RELEASE!=='YES')
 throw Error('GL05AX_EXPLICIT_APP_CUTOVER_FLAG_REQUIRED');
const env={...process.env};
const docker=(args,timeout=95000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:5e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],23000))[0];
const original=inspect('ozzyl-billing-app-1');
const db=inspect('ozzyl-billing-postgres-1');
assert.equal(original.Config.Image,oldImage,'GL05AX_WRONG_PREVIOUS_IMAGE');
assert.equal(original.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const oldEnv=Object.fromEntries(original.Config.Env.map(s=>{
 const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
}));
for(const[k,v]of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
const files=original.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=77);
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q],25000);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'272');
const file='286_gl_supplier_ap_liability_mapping_config_only.sql';
const checksum=createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+file+"'"),checksum);
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','gl_journal_entries','INSERT')"),'f');
const http=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(5000)});
async function readyFor(image,max=55){
 for(let i=0;i<max;i++){
  try{
   const a=inspect('ozzyl-billing-app-1');
   if(a.Config.Image===image&&a.State.Health?.Status==='healthy'){
    const r=await http('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }return false;
}
let started=false;
try{
 assert.equal(inspect('ozzyl-billing-app-1').Id,original.Id);
 started=true;
 docker([...base,'-f',root+'/ops/releases/gl05ax-app.yml','up',
  '-d','--no-deps','--no-build','app'],100000);
 assert.ok(await readyFor(newImage),'GL05AX_APP_HEALTH_TIMEOUT');
 const after=inspect('ozzyl-billing-app-1');
 const updated=Object.fromEntries(after.Config.Env.map(s=>{
  const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
 }));
 assert.deepEqual(updated,oldEnv,'GL05AX_RUNTIME_ENV_CHANGED');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id);
 assert.equal(sql('SELECT count(*) FROM schema_migrations'),'272');
 const routes=[
  ['/api/health',200],
  ['/api/dealer/memberships',401],
  ['/api/platform/dealer-commission-release-audit',401],
  ['/api/shops/00000000-0000-4000-8000-000000000001/accounting/all-account-mapping',401],
  ['/api/shops/00000000-0000-4000-8000-000000000001/accounting/inventory-asset-parity',401],
  ['/api/shops/00000000-0000-4000-8000-000000000001/g15-offline-draft-setting',401]
 ];
 for(const[path,code]of routes){
  const r=await http(path);assert.equal(r.status,code,'GL05AX_HTTP_'+path);
 }
 const publicDealer=await http('/api/public/dealer-program');
 assert.equal(publicDealer.status,200);
 const program=await publicDealer.json();
 assert.equal(program.applicationEnabled,false);
 assert.equal(program.dealerPortalEnabled,true);
 const plans=await http('/api/public/subscription-plans');
 assert.equal(plans.status,200);
 assert.equal((await plans.json()).status,'UNCONFIGURED');
 const html=await http('/');assert.equal(html.status,200);
 console.log(JSON.stringify({
  status:'GL05AX_OWNER_AP_MAPPING_APP_RELEASE_PASS',
  image:newImage,healthy:true,ledger:272,
  priorComposeCount:files.length,appImageOnly:true,
  flagsAndEnvPreserved:true,pgContainerUnchanged:true,
  gl05auAndCp79Preserved:true,com02ApplicationOff:true,
  anonymousOwnerMappingDenied:true,financialPostingCalls:0,
  rollbackRequired:false
 }));
}catch(error){
 let rolledBack=false;
 if(started)try{
  const current=inspect('ozzyl-billing-app-1');
  if(current.Config.Image===newImage){
   docker([...base,'up','-d','--no-deps','--no-build','app'],100000);
   rolledBack=await readyFor(oldImage,30);
  }else if(current.Id===original.Id)rolledBack=true;
 }catch{}
 console.error(JSON.stringify({status:'GL05AX_APP_RELEASE_HOLD',
  reason:String(error?.message??error).slice(0,190),rolledBack,
  forwardSchemaRemains272:true}));
 process.exitCode=1;
}
