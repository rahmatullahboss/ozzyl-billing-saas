/**
 * End-to-end Android native transport -> isolated local HTTPS -> real Fastify/PG18.
 * Absolutely no production DB, merchant account, CI, or live billing writes.
 * Always drops its per-run database and temporary TLS certificate/key.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir,hostname} from 'node:os';
import {join} from 'node:path';
import {createServer as tlsServer} from 'node:https';
import {request as httpRequest} from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import pg from 'pg';
import argon2 from 'argon2';
import sharp from 'sharp';
import {config} from '../src/config.js';

const cwd=process.cwd();
const inventoryOnly=process.env.OZZYL_ANDROID_INVENTORY_QA==='YES';
const device=process.env.OZZYL_ANDROID_QA_EMULATOR??'emulator-5560';
assert.match(device,/^emulator-[0-9]{4}$/);
assert.notEqual(process.env.NODE_ENV,'production');
assert.equal(process.env.OZZYL_A00_ANDROID_REAL_QA,'YES',
  'Android real Fastify test requires explicit disposable-only opt-in');
assert.equal(process.env.OZZYL_ELECTRONICS_DISPOSABLE_QA,'YES',
  'Android billing test must use the labeled temporary PG18 wrapper');
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
const expectedPort=inventoryOnly?process.env.OZZYL_ANDROID_INVENTORY_PG_PORT:'55492';
if(inventoryOnly){
  assert.equal(hostname(),'pcare');
  assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES);
  const name=process.env.OZZYL_ANDROID_INVENTORY_PG_CONTAINER??'';
  assert.match(name,/^ozzyl-elec-pg18-[a-f0-9]{10}$/);
  assert.match(expectedPort??'',/^\d{4,5}$/);
  const inspected=spawnSync('docker',['inspect',name],{encoding:'utf8',timeout:10000});
  assert.equal(inspected.status,0);
  const c=JSON.parse(inspected.stdout)[0];
  assert.equal(c.Config.Image,'postgres:18-alpine');
  assert.equal(c.Config.Labels['ozzyl.qa'],'electronics-disposable');
  assert.deepEqual(c.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:''}]);
  assert.deepEqual(c.NetworkSettings.Ports['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:expectedPort}]);
  assert.ok(c.HostConfig.Tmpfs['/var/lib/postgresql']);
}
for(const u of [owner,app]){
  assert.equal(u.hostname,'127.0.0.1');
  assert.equal(u.port,expectedPort);
  assert.equal(u.pathname,'/ozzyl_billing');
}
assert.equal(owner.username,'ozzyl_owner');
assert.equal(app.username,'ozzyl_app');
const sdk=process.env.ANDROID_HOME??'/opt/android-sdk';
const adb=join(sdk,'platform-tools','adb');
const tag=randomBytes(6).toString('hex');
const dbName='ozzyl_android_e2e_'+tag;
const qaPassword='Qa'+randomBytes(18).toString('base64url')+'9!';
const email=n=>n+'-'+tag+'@example.invalid';
const users=[email('owner-a'),email('owner-b'),email('cashier-a')];
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const qaOwnerUrl=new URL(owner);qaOwnerUrl.pathname='/'+dbName;
const qaAppUrl=new URL(app);qaAppUrl.pathname='/'+dbName;
// Dedicated, random, disposable auth writers. 061/062 explicitly deny generic
// ozzyl_app login/session writes. Never bypass that security for an Android QA.
const controlRole='ozzyl_android_authcontrol_'+tag;
const sessionRole='ozzyl_android_authsession_'+tag;
const controlPassword=randomBytes(32).toString('hex');
const sessionPassword=randomBytes(32).toString('hex');
const controlUrl=new URL(qaAppUrl);
controlUrl.username=controlRole;controlUrl.password=controlPassword;
const sessionUrl=new URL(qaAppUrl);
sessionUrl.username=sessionRole;sessionUrl.password=sessionPassword;
const commerceRole='ozzyl_android_commerce_'+tag;
const commercePassword=randomBytes(32).toString('hex');
const commerceUrl=new URL(qaAppUrl);commerceUrl.username=commerceRole;commerceUrl.password=commercePassword;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:qaOwnerUrl.toString(),
  ...(inventoryOnly?{COMMERCE_CAPABILITY_DATABASE_URL:commerceUrl.toString(),ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G07_PILOT_SHOPS:'',OZZYL_G08_PILOT_SHOPS:''}:{}),
  AUTH_CONTROL_DATABASE_URL:controlUrl.toString(),
  AUTH_SESSION_DATABASE_URL:sessionUrl.toString(),
  DATABASE_URL:qaAppUrl.toString(),ENABLE_LOCAL_SIGNUP:'false',
  OZZYL_INTEGRATION_QA:'1',API_HOST:'127.0.0.1',
  APP_ORIGIN:'http://127.0.0.1:5175'};
let admin,qaOwner,api,proxy,certDir,mediaDir,proxyPort,reverseAdded=false,dbCreated=false;
let controlCreated=false,sessionCreated=false,commerceCreated=false;
function run(program,args,opts={}){
  const r=spawnSync(program,args,{cwd:opts.cwd??cwd,
    env:{...process.env,ANDROID_HOME:sdk,JAVA_HOME:process.env.JAVA_HOME??'/usr/lib/jvm/java-21-openjdk-amd64'},
    encoding:'utf8',timeout:opts.timeout??60000,maxBuffer:8*1024*1024});
  if(r.error||r.status!==0)throw Error('Command failed: '+program+' '+args.slice(0,4).join(' ')+
    ' '+String(r.stderr||'').slice(-1400));
  return r.stdout??'';
}
// Keep the Node TLS reverse proxy responsive during Android instrumentation.
async function runAsync(program,args,timeout=90000){
  return await new Promise((resolve,reject)=>{
    const child=spawn(program,args,{cwd,stdio:['ignore','pipe','pipe'],
      env:{...process.env,ANDROID_HOME:sdk}});
    let out='',err='';
    child.stdout.on('data',chunk=>{out=(out+chunk.toString()).slice(-8000);});
    child.stderr.on('data',chunk=>{err=(err+chunk.toString()).slice(-1200);});
    const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',code=>{
      clearTimeout(timer);
      if(code!==0)reject(Error('Android instrumentation failed: '+err.slice(-800)));
      else resolve(out);
    });
  });
}
async function ready(url,attempts=70) {
  for(let i=0;i<attempts;i++){
    try {const r=await fetch(url,{signal:AbortSignal.timeout(1200)});if(r.ok)return;}
    catch {}
    await pause(250);
  }
  throw Error('Isolated Fastify QA server did not become ready');
}
async function closeServer(server){
  if(!server)return;
  await new Promise(resolve=>server.close(()=>resolve()));
}
try {
  const devices=run(adb,['devices','-l']);
  assert.ok(devices.split('\n').some(line=>line.startsWith(device+' ')&&/\sdevice\s/.test(line)),
    'Only an online local Android emulator is allowed');
  admin=new pg.Client({connectionString:adminUrl.toString()});
  await admin.connect();
  const details=await admin.query('SELECT current_setting(\'server_version_num\')::int AS version,current_database() AS db,current_user AS actor');
  assert.equal(details.rows[0].db,'postgres');
  assert.equal(details.rows[0].actor,'ozzyl_owner');
  assert.ok(details.rows[0].version>=180000&&details.rows[0].version<190000);
  await admin.query('CREATE DATABASE "'+dbName+'"');
  dbCreated=true;

  const migrated=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
    cwd,encoding:'utf8',env,timeout:45000,maxBuffer:4*1024*1024});
  if(migrated.status!==0)throw Error('Disposable PostgreSQL migration failed: '+String(migrated.stderr||'').slice(-1200));
  assert.match(migrated.stdout,/MIGRATION_PASS/);
  // Provision only the two required restricted logins, in disposable local PG18.
  // Neither role may SET the protected NOLOGIN role or create additional roles.
  for(const [role,password,group] of [
    [controlRole,controlPassword,'ozzyl_auth_control_writer'],
    [sessionRole,sessionPassword,'ozzyl_auth_session_writer'],
    ...(inventoryOnly?[[commerceRole,commercePassword,'ozzyl_commerce_capability_writer']]:[])
  ]){
    assert.match(role,/^ozzyl_android_(?:authcontrol|authsession|commerce)_[a-f0-9]{12}$/);
    assert.match(password,/^[a-f0-9]{64}$/);
    await admin.query('CREATE ROLE "'+role+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS '+
      "NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '"+password+"'");
    if(role===controlRole)controlCreated=true;else if(role===sessionRole)sessionCreated=true;else commerceCreated=true;
    await admin.query('GRANT '+group+' TO "'+role+'" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  }
  console.log('PASS isolated PG18 migration and restricted writer logins');

  qaOwner=new pg.Client({connectionString:qaOwnerUrl.toString()});
  await qaOwner.connect();
  const hashed=await argon2.hash(qaPassword,{type:argon2.argon2id});
  const ids=[];
  for(const [i,address] of users.entries()){
    const r=await qaOwner.query('INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id',
      [address,'QA Android User '+(i+1),hashed]);
    ids.push(r.rows[0].id);
  }
  const shops=[];
  for(let i=0;i<2;i++){
    const r=await qaOwner.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '14 days') RETURNING id",
      ['qa-android-'+tag+'-'+i,'Android QA Shop '+(i+1),ids[i]]);
    shops.push(r.rows[0].id);
    await qaOwner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[shops[i],ids[i]]);
  }
  await qaOwner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",[shops[0],ids[2]]);
  const productRow=(await qaOwner.query('INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor) VALUES($1,$2,$3,1500) RETURNING id,barcode_code',
    [shops[0],'Android QA Media Product','ANDROID-MEDIA-'+tag])).rows[0];
  const product=productRow.id;
  const image=await sharp({create:{width:20,height:20,channels:3,background:'#078875'}}).webp().toBuffer();
  console.log('PASS three verified QA identities, two isolated shops');

  // Allocate an ephemeral loopback-only port, without inspecting other services.
  const {createServer}=await import('node:net');
  const apiPort=await new Promise((resolve,reject)=>{
    const s=createServer();s.once('error',reject);
    s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port));});
  });
  mediaDir=await mkdtemp(join(cwd,'.ozzyl-android-media-'));
  const qaEnv={...env,API_PORT:String(apiPort),OZZYL_MEDIA_STORAGE:'local',OZZYL_MEDIA_DIR:mediaDir};
  api=spawn(process.execPath,['--import','tsx','src/server.ts'],{cwd,env:qaEnv,stdio:['ignore','pipe','pipe']});
  let apiError='';
  api.stderr.on('data',chunk=>{apiError=(apiError+chunk.toString()).slice(-1800);});
  try{await ready('http://127.0.0.1:'+apiPort+'/api/ready');}
  catch(error){
    const safe=apiError.replace(/postgres[^\s]*/gi,'[REDACTED_DB_URL]');
    throw Error('Fastify QA startup failed: '+safe.slice(-1500),{cause:error});
  }
  console.log('PASS isolated Fastify real HTTP ready');

  certDir=await mkdtemp(join(tmpdir(),'ozzyl-android-tls-'));
  const key=join(certDir,'qa.key'),cert=join(certDir,'qa.crt');
  run('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
    '-days','1','-subj','/CN=android-qa.test','-addext','subjectAltName=DNS:android-qa.test']);
  const certificate=await readFile(cert),privateKey=await readFile(key);
  proxy=tlsServer({key:privateKey,cert:certificate},(req,res)=>{
    if(!req.url?.startsWith('/api/')||!['GET','POST','PUT','PATCH','DELETE'].includes(req.method)){
      res.writeHead(403);res.end();return;
    }
    const h={...req.headers,host:'127.0.0.1:'+apiPort};
    const upstream=httpRequest({hostname:'127.0.0.1',port:apiPort,path:req.url,
      method:req.method,headers:h},response=>{
      res.writeHead(response.statusCode??502,response.headers);
      response.pipe(res);
    });
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
    req.pipe(upstream);
  });
  await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(0,'127.0.0.1',resolve);});
  proxyPort=proxy.address().port;
  run(adb,['-s',device,'reverse','tcp:'+proxyPort,'tcp:'+proxyPort]);
  reverseAdded=true;
  // Use raw cert bytes; openssl output is binary, not UTF-8.
  const raw=spawnSync('openssl',['x509','-in',cert,'-outform','DER'],{encoding:null,timeout:12000});
  if(raw.status!==0)throw Error('QA cert encoding failed');
  const cert64=raw.stdout.toString('base64');
  const gradle=process.platform==='win32'?'gradlew.bat':'./gradlew';
  run(gradle,[':app:assembleDebug',':app:assembleDebugAndroidTest','--offline','--no-daemon','--max-workers=2'],
    {cwd:join(cwd,'android'),timeout:120000});
  run(adb,['-s',device,'install','-r',join(cwd,'android/app/build/outputs/apk/debug/app-debug.apk')],{timeout:45000});
  run(adb,['-s',device,'install','-r',join(cwd,'android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk')],{timeout:45000});
  const output=await runAsync(adb,['-s',device,'shell','am','instrument','-w',
    '-e','class',inventoryOnly?'com.ozzyl.billing.OzzylFastifyBillingE2ETest#systemwideInventoryWithRealNativeTransport':'com.ozzyl.billing.OzzylFastifyBillingE2ETest,com.ozzyl.billing.OzzylUiBillingE2ETest',
    '-e','qaPort',String(proxyPort),
    '-e','qaCert',cert64,
    '-e','qaPassword',qaPassword,
    '-e','ownerAEmail',users[0],
    '-e','ownerBEmail',users[1],
    '-e','cashierAEmail',users[2],
    '-e','shopB',shops[1],
    '-e','qaProductId',product,
    '-e','qaBarcode',productRow.barcode_code,
    '-e','qaWebp',image.toString('base64'),
    '-e','qaRunId',tag,
    'com.ozzyl.billing.test/androidx.test.runner.AndroidJUnitRunner'],85000);
  if(!(inventoryOnly?/\bOK \(1 test\)/:/\bOK \(2 tests\)/).test(output)||/FAILURES!!!|There was [0-9]+ failure/.test(output))
    throw Error('Android genuine Fastify + React UI E2E rejected: '+output.slice(-3000));
  if(inventoryOnly){
    const facts=(await qaOwner.query(`SELECT
      (SELECT count(*)::int FROM inventory_shop_module_events WHERE shop_id=$1) AS events,
      (SELECT count(*)::int FROM inventory_shop_module_events WHERE shop_id=$2) AS other_events,
      (SELECT count(*)::int FROM inventory_cycle_counts WHERE shop_id=$1) AS counts,
      (SELECT count(*)::int FROM catalog_product_variants WHERE shop_id=$1) AS variants,
      (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND sku='ANDROID-QA-VARIANT') AS stock,
      (SELECT count(*)::int FROM invoices) AS invoices`,shops)).rows[0];
    assert.deepEqual(facts,{events:4,other_events:0,counts:1,variants:1,stock:'9',invoices:0});
    console.log(JSON.stringify({status:'ANDROID_REAL_INVENTORY_QA_PASS',androidInstrumented:'1/1',verifiedUsers:3,isolatedShops:2,...facts,noProductionChanges:true}));
  }else{
  const count=await qaOwner.query('SELECT count(*)::int AS count FROM invoices WHERE shop_id=$1',[shops[0]]);
  assert.equal(count.rows[0].count,3,'Owner, cashier and React UI must each post one invoice despite replays');
  const mediaCount=await qaOwner.query('SELECT count(*)::int AS count FROM product_media_events WHERE shop_id=$1',[shops[0]]);
  assert.equal(mediaCount.rows[0].count,1,'Idempotent WebP upload must write exactly one media event');
  console.log(JSON.stringify({status:'ANDROID_REAL_FASTIFY_QA_PASS',androidInstrumented:'2/2',
    verifiedUsers:3,isolatedShops:2,postedInvoices:3,idempotency:'one invoice per owner/cashier/UI request',
    access:'cross-tenant+cashier denied',noProductionChanges:true}));
  }
} finally {
  if(reverseAdded)try{run(adb,['-s',device,'reverse','--remove','tcp:'+proxyPort],{timeout:10000});}catch{}
  if(proxy)await closeServer(proxy).catch(()=>{});
  if(api){api.kill('SIGTERM');await Promise.race([
    new Promise(resolve=>api.once('exit',resolve)),pause(2000)
  ]);if(api.exitCode===null)api.kill('SIGKILL');}
  if(qaOwner)await qaOwner.end().catch(()=>{});
  if(admin){
    if(dbCreated){
      try{await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');console.log('PASS disposed QA database');}
      catch(e){console.error('QA database cleanup FAILED');process.exitCode=1;}
    }
    // Cluster-global SQL roles are not dropped by DROP DATABASE.
    // Always remove only the two randomly named test roles created above.
    for(const [created,role] of [[commerceCreated,commerceRole],[sessionCreated,sessionRole],[controlCreated,controlRole]]){
      if(!created)continue;
      try{await admin.query('DROP ROLE "'+role+'"');}
      catch{console.error('QA auth writer role cleanup FAILED');process.exitCode=1;}
    }
    await admin.end().catch(()=>{});
  }
  if(certDir)await rm(certDir,{recursive:true,force:true});
  if(mediaDir)await rm(mediaDir,{recursive:true,force:true});
}
