/** Real HTTP registration -> mail verification -> legitimate login/invite ->
 * G07/G08 Settings -> stock/variant writes, only on a new disposable PG18.
 * No real emails, no seeded users/sessions, no production credentials.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {startAgent12SmtpCapture} from './agent12-smtp-capture.mjs';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
assert.equal(process.env.OPS01_DISPOSABLE_HTTP_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.equal(hostname(),'pcare');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES);
const tag=randomBytes(8).toString('hex');
const container='ozzyl-ops01-auth-qa-'+tag, label='ops01-authenticated-http-'+tag;
const pw=()=>randomBytes(24).toString('hex');
const ownerPassword=pw(),appPassword=pw();
const roles=[['ozzyl_ops01_session_'+tag,'ozzyl_auth_session_writer','AUTH_SESSION_DATABASE_URL',pw()],
 ['ozzyl_ops01_control_'+tag,'ozzyl_auth_control_writer','AUTH_CONTROL_DATABASE_URL',pw()],
 ['ozzyl_ops01_commerce_'+tag,'ozzyl_commerce_capability_writer','COMMERCE_CAPABILITY_DATABASE_URL',pw()]];
function cmd(bin,args,options={}){
 const r=spawnSync(bin,args,{encoding:'utf8',timeout:options.timeout??45000,
  env:options.env??process.env,maxBuffer:8*1024*1024});
 if(r.status!==0||r.error)throw Error(bin+'_'+args[0]+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
const docker=(args,options)=>cmd('docker',args,options);
let started=false,db,mail,server,stage='START',report={status:'HOLD',checks:[],productionChanged:false};
const pass=s=>report.checks.push(s);
const close=async fn=>{try{await fn();}catch{report.cleanupWarning=true;}};
try{
 stage='DISPOSABLE_PG18';
 docker(['run','-d','--rm','--pull=never','--name',container,'--label','ozzyl.qa='+label,
  '--publish','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
  '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB=ozzyl_billing',
  '-e','POSTGRES_PASSWORD='+ownerPassword,'postgres:18-alpine']);
 started=true;
 assert.equal(docker(['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]),label);
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',container,'5432/tcp']))?.[1];
 assert.ok(port);
 const url=(user,password)=>'postgres://'+user+':'+password+'@127.0.0.1:'+port+'/ozzyl_billing';
 const ownerUrl=url('ozzyl_owner',ownerPassword),appUrl=url('ozzyl_app',appPassword);
 for(let i=0;i<80;i++){
  const client=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await client.connect();db=client;break;}catch{await client.end().catch(()=>{});await new Promise(r=>setTimeout(r,150));}
 }
 assert.ok(db);
 assert.match((await db.query('SHOW server_version')).rows[0].server_version,/^18\./);
 assert.equal((await db.query("SELECT to_regclass('public.shops') AS shops")).rows[0].shops,null);
 stage='MIGRATE';
 mail=await startAgent12SmtpCapture();
 // Use an explicit fresh environment, not inherited production application
 // configuration or any provider credentials. The captured SMTP is local.
 const isolated={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',
  DATABASE_URL:appUrl,DATABASE_OWNER_URL:ownerUrl,DATABASE_APP_PASSWORD:appPassword,
  APP_ORIGIN:'http://127.0.0.1:5175',API_HOST:'127.0.0.1',ENABLE_LOCAL_SIGNUP:'true',
  ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
  OZZYL_G07_PILOT_SHOPS:'',OZZYL_G08_PILOT_SHOPS:'',
  DEALER_PLATFORM_ENABLED:'false',EMAIL_PROVIDER:'smtp',
  SMTP_URL:'smtp://127.0.0.1:'+mail.port,SMTP_FROM:'QA <qa@example.invalid>'};
 for(const [role,group,key,password] of roles)isolated[key]=url(role,password);
 const parse=s=>s.split('\n').map(l=>{try{return JSON.parse(l);}catch{return null;}}).find(x=>x?.status==='MIGRATION_PASS');
 const migrated=parse(cmd(process.execPath,['--import','tsx','src/migrate.ts'],{env:isolated,timeout:60000}));
 assert.equal(migrated?.applied,MIGRATION_FILES.length);
 const replay=parse(cmd(process.execPath,['--import','tsx','src/migrate.ts'],{env:isolated,timeout:60000}));
 assert.equal(replay?.applied,0);assert.equal(replay?.skipped,MIGRATION_FILES.length);
 report.migrations=MIGRATION_FILES.length;pass('fresh-migration-and-replay');
 for(const [role,group,,password] of roles){
  await db.query('CREATE ROLE '+role+" LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+password+"'");
  await db.query('GRANT '+group+' TO '+role+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
 }
 // config must not inherit a live URL or enable other external integrations.
 for(const k of Object.keys(process.env))if(/^(DATABASE_|AUTH_|COMMERCE_|CASH_REFUND_|CONSENT_|DOMAIN_|DEALER_|OZZYL_|ENABLE_|G11_|G16_|RESEND_|SMTP_|EMAIL_|API_|APP_ORIGIN|TRUST_|META_|PAYMENT_)/.test(k))delete process.env[k];
 Object.assign(process.env,isolated);
 stage='REAL_HTTP_START';
 const {buildApp}=await import('../src/app.js');
 server=await buildApp();
 const origin=await server.listen({host:'127.0.0.1',port:0});
 assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
 async function call(method,path,status,{cookie,body,key}={}){
  const r=await fetch(origin+path,{method,headers:{'x-ozzyl-client':'1',
   ...(cookie?{cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),
   ...(key?{'idempotency-key':key}:{})},
   ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
  const data=await r.json().catch(()=>null);
  // No tokens, cookies, email contents or raw SQL errors in output.
  assert.equal(r.status,status,method+' '+path.replaceAll(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/g,':id')+' code='+String(data?.code??''));
  const set=r.headers.get('set-cookie')??'';
  return {data,cookie:/ozzyl_session=[A-Za-z0-9_-]+/.exec(set)?.[0]};
 }
 async function register(label){
  const email=label+'-'+tag+'@example.invalid',password='QA!'+pw();
  const offset=mail.received.length;
  const r=await call('POST','/api/auth/register',201,{body:{email,password,displayName:'QA '+label,shopName:'QA shop '+label}});
  const shop=r.data.shopId;
  assert.ok(shop&&r.data.requiresVerification);
  await call('POST','/api/auth/login',401,{body:{email,password}});
  const token=mail.token('verify',offset);assert.ok(token);
  const verified=await call('POST','/api/auth/verify-email',200,{body:{token}});
  assert.ok(verified.cookie);
  await call('POST','/api/auth/verify-email',422,{body:{token}});
  await call('POST','/api/auth/logout',200,{cookie:verified.cookie});
  await call('GET','/api/me',401,{cookie:verified.cookie});
  const {cookie}=await call('POST','/api/auth/login',200,{body:{email,password}});
  assert.ok(cookie);
  const me=(await call('GET','/api/me',200,{cookie})).data;
  assert.ok(me.shops.some(x=>x.id===shop&&x.role==='OWNER'));
  return {shop,cookie};
 }
 stage='REGISTER_VERIFY_LOGIN';
 const a=await register('pilot'),b=await register('other');
 pass('two-real-owner-registrations-verifications-logins');
 const path=(s,p)=>'/api/shops/'+s.shop+p;
 stage='CASHIER_INVITE';
 const offset=mail.received.length,staffEmail='cashier-'+tag+'@example.invalid',staffPassword='QA!'+pw();
 await call('POST',path(a,'/staff'),201,{cookie:a.cookie,body:{email:staffEmail,displayName:'QA Cashier'}});
 const invitation=mail.token('invite',offset);assert.ok(invitation);
 await call('POST','/api/auth/invitation/accept',200,{body:{token:invitation,password:staffPassword}});
 await call('POST','/api/auth/invitation/accept',422,{body:{token:invitation,password:staffPassword}});
 const cashier=(await call('POST','/api/auth/login',200,{body:{email:staffEmail,password:staffPassword}})).cookie;
 assert.ok(cashier);
 assert.ok((await call('GET','/api/me',200,{cookie:cashier})).data.shops.some(x=>x.id===a.shop&&x.role==='CASHIER'));
 pass('cashier-invite-accept-login');
 const settings='/inventory/pilot-modules/settings',availability='/inventory/pilot-modules';
 const get=(who,p)=>call('GET',path(who,p),200,{cookie:who.cookie});
 const enabled={enabled:true,expectedVersion:0,reason:'Isolated authenticated QA'};
 const change=(who,module,status,body=enabled,key=randomUUID())=>call('PUT',path(who,settings+'/'+module),status,{cookie:who.cookie,body,key});
 stage='DEFAULT_OFF_AND_OPERATOR_SCOPE';
 const before=(await get(a,settings)).data;
 assert.equal(before.writerConfigured,true);assert.equal(before.schemaReady,true);
 assert.ok(before.modules.every(x=>!x.enabled&&!x.operatorEligible&&x.version===0));
 await change(a,'G07',409);
 process.env.OZZYL_G07_PILOT_SHOPS=a.shop;process.env.OZZYL_G08_PILOT_SHOPS=a.shop;
 assert.deepEqual((await get(a,availability)).data,{g07:false,g08:false});
 assert.ok((await get(a,settings)).data.modules.every(x=>x.operatorEligible&&!x.enabled));
 await change(b,'G07',409);
 await call('PUT',path(a,settings+'/G07'),403,{cookie:cashier,body:enabled,key:randomUUID()});
 await call('GET',path(a,settings),403,{cookie:b.cookie});
 await call('GET',path(a,settings),401);
 pass('operator-allowlist-and-role-denials');
 stage='OWNER_SETTINGS';
 for(const module of ['G07','G08']){
  const key=randomUUID();
  const saved=(await change(a,module,200,enabled,key)).data;
  assert.equal(saved.enabled,true);assert.equal(saved.version,1);
  assert.equal((await change(a,module,200,enabled,key)).data.replayed,true);
  await change(a,module,409,{...enabled,reason:'Different command'},key);
  await change(a,module,409,{...enabled,enabled:false});
 }
 assert.deepEqual((await get(a,availability)).data,{g07:true,g08:true});
 assert.deepEqual((await get(b,availability)).data,{g07:false,g08:false});
 assert.deepEqual((await call('GET',path(a,availability),200,{cookie:cashier})).data,{g07:false,g08:false});
 const history=(await get(a,settings+'/history')).data.events;
 assert.equal(history.length,2);
 pass('audited-owner-opt-in-cas-and-replay');
 stage='VARIANT_CREATE';
 const groups='/variant-groups',group={name:'QA shirts',unitCode:'PCS',categoryId:null};
 await call('POST',path(b,groups),404,{cookie:b.cookie,body:group,key:randomUUID()});
 await call('POST',path(a,groups),403,{cookie:cashier,body:group,key:randomUUID()});
 const parent=(await call('POST',path(a,groups),201,{cookie:a.cookie,body:group,key:randomUUID()})).data.parentId;
 const variant={size:'M',color:'Red',sku:'QA-'+tag,unitPriceMinor:15000,costPriceMinor:7000,initialStockQuantity:'10',active:true};
 const vk=randomUUID(),vp=groups+'/'+parent+'/variants';
 const v=(await call('POST',path(a,vp),201,{cookie:a.cookie,body:variant,key:vk})).data;
 assert.equal(v.stockBaseUnits,'10');
 assert.equal((await call('POST',path(a,vp),200,{cookie:a.cookie,body:variant,key:vk})).data.replayed,true);
 const scan=(await get(a,'/products/scan/'+v.barcodeCode)).data.product;
 assert.equal(scan.id,v.productId);
 pass('variant-creation-barcode-and-replay');
 stage='STOCK_COUNT';
 const count='/stock-counts',snapshot=count+'/products/'+v.productId+'/snapshot';
 await call('GET',path(a,snapshot),403,{cookie:cashier});
 await call('GET',path(b,count),404,{cookie:b.cookie});
 const s=(await get(a,snapshot)).data;
 assert.equal(s.physicalBaseUnits,'10');
 const countBody={productId:v.productId,countedQuantity:'9',observedBaseUnits:s.physicalBaseUnits,
  observedStockRevision:s.stockRevision,reservedBaseUnits:s.reservedBaseUnits,varianceReason:'One damaged unit'};
 const ck=randomUUID();
 const c=(await call('POST',path(a,count),201,{cookie:a.cookie,body:countBody,key:ck})).data;
 assert.equal(c.status,'PENDING');assert.equal(c.varianceBaseUnits,'-1');
 assert.equal((await call('POST',path(a,count),200,{cookie:a.cookie,body:countBody,key:ck})).data.replayed,true);
 const approve=count+'/'+c.countId+'/approve',ak=randomUUID();
 await call('POST',path(a,approve),403,{cookie:cashier,body:{},key:randomUUID()});
 assert.equal((await call('POST',path(a,approve),200,{cookie:a.cookie,body:{},key:ak})).data.stockOnHandBaseUnits,'9');
 assert.equal((await call('POST',path(a,approve),200,{cookie:a.cookie,body:{},key:ak})).data.replayed,true);
 assert.equal((await get(a,snapshot)).data.physicalBaseUnits,'9');
 pass('count-submit-approve-stock-and-replay');
 stage='OWNER_OPT_OUT';
 for(const module of ['G07','G08'])await change(a,module,200,{enabled:false,expectedVersion:1,reason:'QA complete disable'});
 assert.deepEqual((await get(a,availability)).data,{g07:false,g08:false});
 await call('GET',path(a,count),404,{cookie:a.cookie});
 await call('GET',path(a,groups),404,{cookie:a.cookie});
 assert.equal((await get(a,settings+'/history')).data.events.length,4);
 const facts=(await db.query("SELECT (SELECT count(*)::int FROM catalog_products WHERE shop_id=$2) other_products,(SELECT count(*)::int FROM inventory_shop_module_events WHERE shop_id=$1) events,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$3 AND kind='CORRECTION') corrections,(SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$3) stock",[a.shop,b.shop,v.productId])).rows[0];
 assert.deepEqual(facts,{other_products:0,events:4,corrections:1,stock:9});
 pass('opt-out-and-database-reconciliation');
 for(const cookie of [a.cookie,b.cookie,cashier]){await call('POST','/api/auth/logout',200,{cookie});await call('GET','/api/me',401,{cookie});}
 pass('logout-revocation');
 report.status='OPS01_AUTHENTICATED_DISPOSABLE_HTTP_E2E_PASS';
 report.capturedLocalEmails=mail.received.length;
}catch(e){
 report.failedStage=stage;report.error=String(e?.message??e).slice(0,200);process.exitCode=1;
}finally{
 if(server)await close(()=>server.close());
 if(mail)await close(()=>mail.close());
 if(db)await close(()=>db.end());
 if(started){
  try{assert.equal(docker(['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]),label);
   docker(['stop','-t','2',container]);report.disposableContainerRemoved=true;
  }catch{report.disposableContainerRemoved=false;process.exitCode=1;}
 }
 console.log(JSON.stringify(report));
 // Imported application pools may keep the disposable process open.
 process.exit(process.exitCode??0);
}
