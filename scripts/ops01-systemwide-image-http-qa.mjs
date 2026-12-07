/** Verify paired inventory candidate Docker image using a disposable network-none PG18
 * namespace shared only by the QA containers. No production network, database, env, or volumes. */
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
assert.equal(hostname(),'pcare');
assert.equal(process.env.OPS01_SYSTEMWIDE_IMAGE_QA,'YES');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES);
const tag=randomBytes(8).toString('hex'),label='ops01-startup-'+tag;
const db='ozzyl-'+label+'-pg';
const next=process.env.OPS01_SYSTEMWIDE_IMAGE;
assert.match(next??'',/^ozzyl-billing:ops01-systemwide-[a-f0-9]{12}$/);
const shopA=randomUUID(),shopB=randomUUID(),ownerA=randomUUID(),ownerB=randomUUID(),cashier=randomUUID();
const sessionPassword=pwLater(),controlPassword=pwLater(),commercePassword=pwLater(),loginPassword=pwLater();
function pwLater(){return randomBytes(24).toString('hex');}
const pw=()=>randomBytes(24).toString('hex'),op=pw(),ap=pw();
const report={status:'HOLD',productionChanged:false,images:[]};
const own=new Set();let stage='START';
function docker(args,timeout=15000){
 const r=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:4*1024*1024});
 if(r.status!==0||r.error)throw Error('DOCKER_'+args[0]+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
function inspect(name){return JSON.parse(docker(['inspect',name]))[0];}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function clean(name){if(own.has(name)&&inspect(name).Config.Labels?.['ozzyl.qa']===label){docker(['rm','-f',name]);own.delete(name);}}
try{
 stage='DB';
 docker(['run','-d','--pull=never','--name',db,'--label','ozzyl.qa='+label,'--network','none',
  '--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner',
  '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_PASSWORD='+op,'postgres:18-alpine']);own.add(db);
 assert.equal(inspect(db).HostConfig.NetworkMode,'none');
 let ready=false;for(let i=0;i<50;i++){try{docker(['exec',db,'pg_isready','-h','127.0.0.1','-U','ozzyl_owner','-d','ozzyl_billing']);ready=true;break;}catch{await delay(300);}}
 assert.ok(ready);
 stage='MIGRATE';
 const ownerUrl='postgres://ozzyl_owner:'+op+'@127.0.0.1:5432/ozzyl_billing';
 const appUrl='postgres://ozzyl_app:'+ap+'@127.0.0.1:5432/ozzyl_billing';
 const env={NODE_ENV:'production',DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:ap,
  APP_ORIGIN:'https://qa.example.invalid',EMAIL_PROVIDER:'smtp',SMTP_URL:'smtp://mail.example.invalid:587',
  SMTP_FROM:'QA <qa@example.com>',API_HOST:'0.0.0.0',API_PORT:'8788',
  ENABLE_PUBLIC_SIGNUP:'false',ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
  OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G07_PILOT_SHOPS:'',OZZYL_G08_PILOT_SHOPS:'',DEALER_PLATFORM_ENABLED:'false',
  AUTH_SESSION_DATABASE_URL:'postgres://qa_session:'+sessionPassword+'@127.0.0.1:5432/ozzyl_billing',
  AUTH_CONTROL_DATABASE_URL:'postgres://qa_control:'+controlPassword+'@127.0.0.1:5432/ozzyl_billing',
  COMMERCE_CAPABILITY_DATABASE_URL:'postgres://qa_commerce:'+commercePassword+'@127.0.0.1:5432/ozzyl_billing'};
 const args=e=>Object.entries(e).flatMap(([k,v])=>['-e',k+'='+v]);
 const migration=docker(['run','--rm','--pull=never','--network','container:'+db,...args({...env,DATABASE_OWNER_URL:ownerUrl}),next,
  'node','dist/server/migrate.js'],60000);
 const receipt=migration.split('\n').map(l=>{try{return JSON.parse(l);}catch{return null;}}).find(x=>x?.status==='MIGRATION_PASS');
 assert.equal(receipt?.ledgerEntries,262);report.migrations=262;
 stage='SYNTHETIC_FIXTURE';
 // Disposable fixture only: verified test users, no inserted sessions or preferences.
 // The real password login and restricted writer must create all subsequent state.
 const seed="const pg=require('pg'),argon=require('argon2');(async()=>{const c=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});await c.connect();try{for(const [name,group,pw] of [['qa_session','ozzyl_auth_session_writer',process.env.QA_SESSION],['qa_control','ozzyl_auth_control_writer',process.env.QA_CONTROL],['qa_commerce','ozzyl_commerce_capability_writer',process.env.QA_COMMERCE]]){await c.query('CREATE ROLE '+name+' LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '+String.fromCharCode(39)+pw+String.fromCharCode(39));await c.query('GRANT '+group+' TO '+name+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE')}const hash=await argon.hash(process.env.QA_LOGIN,{type:argon.argon2id});const ids=JSON.parse(process.env.QA_IDS);for(const [id,email] of [[ids.ownerA,'owner-a@example.invalid'],[ids.ownerB,'owner-b@example.invalid'],[ids.cashier,'cashier@example.invalid']])await c.query(\"INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA',$3,now())\",[id,email,hash]);for(const [id,user,slug] of [[ids.shopA,ids.ownerA,'qa-a'],[ids.shopB,ids.ownerB,'qa-b']]){await c.query(\"INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic QA',$3,now()+interval '30 days')\",[id,slug,user]);await c.query(\"INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)\",[id,user]);}await c.query(\"INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)\",[ids.shopA,ids.cashier]);console.log('FIXTURE_OK')}finally{await c.end()}})().catch(()=>process.exit(1));";
 assert.equal(docker(['run','--rm','--pull=never','--network','container:'+db,...args({...env,DATABASE_OWNER_URL:ownerUrl,
  QA_SESSION:sessionPassword,QA_CONTROL:controlPassword,QA_COMMERCE:commercePassword,QA_LOGIN:loginPassword,
  QA_IDS:JSON.stringify({shopA,shopB,ownerA,ownerB,cashier})}),next,'node','-e',seed]),'FIXTURE_OK');
 for(const [kind,image] of [['paired',next]]){
  stage='START_'+kind;
  const name='ozzyl-'+label+'-'+kind;
  const start=Date.now();
  docker(['run','-d','--pull=never','--name',name,'--label','ozzyl.qa='+label,'--network','container:'+db,
    '--health-cmd',"node -e \"fetch('http://127.0.0.1:8788/api/ready').then(x=>process.exit(x.ok?0:1)).catch(()=>process.exit(1))\"",
    '--health-interval','15s','--health-timeout','5s','--health-retries','5',...args(env),image]);own.add(name);
  assert.equal(inspect(name).HostConfig.NetworkMode,'container:'+inspect(db).Id);
  let result=null;
  const probe="(async()=>{const b='http://127.0.0.1:8788';const a=await fetch(b+'/api/ready',{signal:AbortSignal.timeout(2500)});const j=await a.json();const h=await fetch(b+'/app/settings',{signal:AbortSignal.timeout(2500)});const html=await h.text();const src=/src=\"([^\"]+\\.js)\"/.exec(html)?.[1];const asset=src?await fetch(new URL(src,b),{signal:AbortSignal.timeout(2500)}):null;const id='"+randomUUID()+"';const st=await fetch(b+'/api/shops/'+id+'/inventory/pilot-modules/settings');const c=await fetch(b+'/api/shops/'+id+'/stock-counts');const v=await fetch(b+'/api/shops/'+id+'/variant-groups');console.log(JSON.stringify({ready:a.status,ok:j.ok,html:h.status,asset:asset?.status,settings:st.status,count:c.status,variants:v.status}));})().catch(()=>process.exit(1));";
  let firstReadyMs=null,healthyMs=null;
  for(let i=0;i<80;i++){
   const state=inspect(name).State;
   if(!state.Running)break;
   try{const p=JSON.parse(docker(['exec',name,'node','-e',probe],10000));if(p.ready===200&&p.ok===true&&p.html===200&&p.asset===200&&p.settings===401&&p.count===401&&p.variants===401){result=p;firstReadyMs??=Date.now()-start;}}catch{}
   if(result&&state.Health?.Status==='healthy'){healthyMs=Date.now()-start;break;}
   await delay(1000);
  }
  const status=inspect(name).State;
  report.images.push({kind,firstReadyMs,healthyMs,health:status.Health?.Status,probe:result});
  assert.ok(result&&healthyMs!==null,'IMAGE_READINESS_NOT_PROVEN_'+kind);
  stage='AUTHENTICATED_PAIRED_HTTP';
  const code=`const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
  const ids=JSON.parse(process.env.QA_IDS),password=process.env.QA_LOGIN,origin='http://127.0.0.1:8788';
  async function req(method,path,status,cookie,body,key){
   const r=await fetch(origin+path,{method,headers:{'x-ozzyl-client':'1',...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
   const data=await r.json();assert.equal(r.status,status,method+' '+path+' '+String(data.code??''));
   return {data,cookie:/ozzyl_session=[A-Za-z0-9_-]+/.exec(r.headers.get('set-cookie')??'')?.[0]};
  }
  (async()=>{const login=async email=>(await req('POST','/api/auth/login',200,null,{email,password})).cookie;
   const a=await login('owner-a@example.invalid'),b=await login('owner-b@example.invalid'),c=await login('cashier@example.invalid');
   assert.ok(a&&b&&c);
   const pa='/api/shops/'+ids.shopA,pb='/api/shops/'+ids.shopB,settings='/inventory/pilot-modules/settings',avail='/inventory/pilot-modules';
   const on={g07:true,g08:true},off={g07:false,g08:false};
   for(const [path,cookie] of [[pa,a],[pb,b]]){
    const state=(await req('GET',path+settings,200,cookie)).data;
    assert.ok(state.writerConfigured&&state.schemaReady&&state.modules.every(m=>m.operatorEligible&&m.enabled&&m.version===0));
    assert.deepEqual((await req('GET',path+avail,200,cookie)).data,on);
    await req('GET',path+'/stock-counts',200,cookie);await req('GET',path+'/variant-groups',200,cookie);
   }
   assert.deepEqual((await req('GET',pa+avail,200,c)).data,off);
   await req('GET',pa+settings,403,c);await req('GET',pa+settings,403,b);
   await req('GET',pa+'/stock-counts',403,c);await req('GET',pb+'/stock-counts',403,a);
   const group={name:'System wide QA variants',unitCode:'PCS',categoryId:null};
   const parent=(await req('POST',pa+'/variant-groups',201,a,group,randomUUID())).data.parentId;
   const v=(await req('POST',pa+'/variant-groups/'+parent+'/variants',201,a,{size:'M',color:'Red',sku:'QA-RED',unitPriceMinor:1000,costPriceMinor:500,initialStockQuantity:'10',active:true},randomUUID())).data;
   const snap=(await req('GET',pa+'/stock-counts/products/'+v.productId+'/snapshot',200,a)).data;
   const count={productId:v.productId,countedQuantity:'9',observedBaseUnits:snap.physicalBaseUnits,observedStockRevision:snap.stockRevision,reservedBaseUnits:snap.reservedBaseUnits,varianceReason:'System wide QA count'};
   const cnt=(await req('POST',pa+'/stock-counts',201,a,count,randomUUID())).data;
   const key=randomUUID(),approval=pa+'/stock-counts/'+cnt.countId+'/approve';
   assert.equal((await req('POST',approval,200,a,{},key)).data.stockOnHandBaseUnits,'9');
   assert.equal((await req('POST',approval,200,a,{},key)).data.replayed,true);
   const disable={enabled:false,expectedVersion:0,reason:'Owner disables module'};
   await req('PUT',pa+settings+'/G07',403,c,disable,randomUUID());await req('PUT',pa+settings+'/G07',403,b,disable,randomUUID());
   for(const module of ['G07','G08']){const k=randomUUID();await req('PUT',pa+settings+'/'+module,200,a,disable,k);assert.equal((await req('PUT',pa+settings+'/'+module,200,a,disable,k)).data.replayed,true);}
   assert.deepEqual((await req('GET',pa+avail,200,a)).data,off);
   assert.deepEqual((await req('GET',pb+avail,200,b)).data,on);
   await req('GET',pa+'/stock-counts',404,a);await req('GET',pa+'/variant-groups',404,a);
   await req('GET',pb+'/stock-counts',200,b);await req('GET',pb+'/variant-groups',200,b);
   for(const module of ['G07','G08'])await req('PUT',pa+settings+'/'+module,200,a,{...disable,enabled:true,expectedVersion:1},randomUUID());
   assert.deepEqual((await req('GET',pa+avail,200,a)).data,on);
   assert.equal((await req('GET',pa+settings+'/history',200,a)).data.events.length,4);
   assert.equal((await req('GET',pb+settings+'/history',200,b)).data.events.length,0);
   for(const cookie of [a,b,c])await req('POST','/api/auth/logout',200,cookie);
   console.log('SYSTEMWIDE_HTTP_OK');
  })().catch(e=>{console.error(String(e.message).replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g,':id'));process.exit(1)});`;
  assert.equal(docker(['exec','-e','QA_IDS='+JSON.stringify({shopA,shopB}),'-e','QA_LOGIN='+loginPassword,name,'node','-e',code],30000),'SYSTEMWIDE_HTTP_OK');
  report.authenticatedPairedHttp=true;
  clean(name);
 }
 report.status='OPS01_SYSTEMWIDE_IMAGE_HTTP_PASS';
}catch(e){report.stage=stage;report.error=String(e?.message??e).slice(0,180);process.exitCode=1;}
finally{
 for(const name of [...own].reverse())try{clean(name);}catch{process.exitCode=1;report.cleanupHold=true;}
 console.log(JSON.stringify(report));
}
