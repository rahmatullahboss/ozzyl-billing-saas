/**
 * A00 Electronics isolated PG18 gate runner.
 *
 * Spins up a named, random-password PostgreSQL 18 container bound ONLY to the
 * local dedicated QA port. Each test creates/drops its own fresh synthetic
 * database. No live application data or provider traffic is touched.
 *
 * Usage:
 *   node scripts/verify-electronics-disposable-pg18.mjs migration
 *   node scripts/verify-electronics-disposable-pg18.mjs serial
 *   node scripts/verify-electronics-disposable-pg18.mjs sms
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {createServer} from 'node:net';
import {hostname} from 'node:os';
import pg from 'pg';
import {waitForLocalMailpit} from './a00-g11-mailpit-ready.mjs';

const suite=process.argv[2];
const nativeShard=/^native-([1-6])([ab])?$/.exec(suite??'');
const r10Mode=/^r10-(browser|specialized)$/.test(suite??'');
const catalogMode=suite==='catalog-import';
if(nativeShard?.[2]&&!['4','5','6'].includes(nativeShard[1]))
  throw Error('PARTITION_ONLY_SUPPORTED_FOR_SHARD_4_5_OR_6');
const suites=Object.freeze({
  migration:['OZZYL_A00_MIGRATION_QA','tests/a00-electronics-migration-pg.test.ts'],
  capability:['OZZYL_A00_CAPABILITY_PG_QA','tests/a00-commerce-shop-capability-pg.test.ts'],
  serial:['OZZYL_ELEC05_PG_QA','tests/pos-elec05-canonical-pg.test.ts'],
  sms:['POS_SMS_PG_TEST','tests/pos-sms-e2e-pg.test.ts'],
  emi:['EMI_PG_TEST','tests/showroom-emi-pg.test.ts'],
  storefront:['OZZYL_A00_STOREFRONT_QA','scripts/verify-storefront-disposable-qa.ts'],
  margin:['OZZYL_A00_MARGIN_QA','scripts/verify-agent07-margin-pg18.mjs'],
  inventory:['OZZYL_A00_INVENTORY_QA','scripts/agent05-combined-inventory-pg-qa.ts'],
  g02:['OZZYL_A00_G02_ONLY_QA','scripts/agent05-inventory-pg-qa.ts'],
  smartpack:['OZZYL_A00_SMARTPACK_QA','scripts/smart-pack-disposable-pg-qa.ts'],
  media:['OZZYL_A00_MEDIA_QA','scripts/verify-r02-private-media-qa.mjs'],
  audit:['R06_REAL_DB','tests/retail-audit.test.ts'],
  ri57:['A00_RI57_REAL_PG','scripts/verify-a00-ri05-ri07-qa.mjs'],
  g13:['OZZYL_G13_EVIDENCE_ENABLED','scripts/verify-g13-isolated-qa.ts'],
  elec06:['OZZYL_ELEC06_QA_LOCAL_ONLY','tests/pos-elec06-chromium-pg-qa.mjs'],
  'android-real':['OZZYL_A00_ANDROID_REAL_QA','scripts/verify-android-real-fastify.mjs'],
  'android-inventory':['OZZYL_A00_ANDROID_REAL_QA','scripts/verify-android-real-fastify.mjs'],
  'skipped-acceptance':['OZZYL_A00_SKIPPED_ACCEPTANCE_QA','scripts/verify-weighted-stock-qa.mjs']
});
if(!Object.hasOwn(suites,suite)&&!nativeShard&&!r10Mode&&!catalogMode){
  console.error('Use migration, capability, serial, sms, emi, storefront, margin, inventory, g02, smartpack, media, audit, ri57, g13, r10-browser, r10-specialized, elec06, android-real, android-inventory, skipped-acceptance, native-1..6 or native-4a/4b/5a/5b/6a/6b');
  process.exit(2);
}
// Managed development terminals may set CI=1. A deliberate one-shot opt-in
// is required even there; production and GitHub Actions always remain blocked.
const localInventoryQa=suite==='android-inventory'&&hostname()==='pcare';
if(process.env.NODE_ENV==='production'||(process.env.CI&&!localInventoryQa)||process.env.CODESPACES||process.env.GITHUB_ACTIONS||
   (suite==='android-inventory'&&!localInventoryQa)||
   process.env.OZZYL_ELECTRONICS_DISPOSABLE_QA!=='YES')
  throw Error('LOCAL_QA_EXPLICIT_OPT_IN_REQUIRED');
// Android's Capacitor Gradle plugin bindings are generated locally, not present
// in fresh Git worktrees. Fail BEFORE creating any disposable database instead
// of misreporting the missing cordova.variables.gradle as an Android failure.
if(['android-real','android-inventory'].includes(suite)&&!existsSync(
  'android/capacitor-cordova-android-plugins/cordova.variables.gradle'))
  throw Error('ANDROID_REAL_CAPACITOR_SYNC_REQUIRED: run npm run mobile:android:sync first');
const label='ozzyl.qa=electronics-disposable';
const name='ozzyl-elec-pg18-'+randomBytes(5).toString('hex');
const qaMailName='ozzyl-elec-mail-'+randomBytes(5).toString('hex');
const ownerPassword=randomBytes(24).toString('hex');
const appPassword=randomBytes(24).toString('hex');
let port=55492;
const dynamicEmiPort=suite==='emi'&&process.env.OZZYL_LOCAL_CI==='1'&&process.env.OZZYL_LOCAL_CI_HOST==='pcare'&&Boolean(process.env.OZZYL_LOCAL_CI_RUN_ID);
const dynamicPgPort=dynamicEmiPort||localInventoryQa;
let started=false;
let mailStarted=false;
let r10MailHttpPort=0,r10MailSmtpPort=0;
function exec(bin,args,timeout=35000){
  const r=spawnSync(bin,args,{encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  if(r.error||r.status!==0)
    throw Error('QA_PROCESS_FAILED: '+bin+' exit='+String(r.error?.code??r.status)+
      ' stderr='+String(r.stderr??'').slice(-500));
  return r.stdout.trim();
}
async function assertFreePort(checkPort=port){
  const server=createServer();
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(checkPort,'127.0.0.1',resolve);
  }).catch(()=>{throw Error('QA_PORT_'+checkPort+'_OCCUPIED: never touch existing services');});
  await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
}
function docker(args){return exec('docker',args,35000);}
async function connected(url){
  for(let i=0;i<60;i++){
    const c=new pg.Client({connectionString:url,connectionTimeoutMillis:750});
    try{
      await c.connect();
      const r=await c.query('SHOW server_version_num');
      assert.equal(Math.floor(Number(r.rows[0].server_version_num)/10000),18);
      await c.end();
      return;
    }catch(e){await c.end().catch(()=>{});}
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw Error('DISPOSABLE_PG18_NOT_READY');
}
try{
  if(!dynamicPgPort)await assertFreePort();
  docker(['run','--detach','--rm','--pull=never',
    '--name',name,'--label',label,
    '--publish',dynamicPgPort?'127.0.0.1::5432':'127.0.0.1:'+port+':5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_USER=ozzyl_owner',
    '--env','POSTGRES_DB=ozzyl_billing',
    '--env','POSTGRES_PASSWORD='+ownerPassword,
    'postgres:18-alpine']);
  started=true;
  assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',name]),'electronics-disposable');
  if(dynamicPgPort){
    const binding=docker(['port',name,'5432/tcp']);
    const match=/^127\.0\.0\.1:(\d+)$/.exec(binding);
    assert.ok(match,'DISPOSABLE_QA_LOOPBACK_ONLY');
    port=Number(match[1]);assert.notEqual(port,55492);
  }
  const owner='postgres://ozzyl_owner:'+ownerPassword+'@127.0.0.1:'+port+'/ozzyl_billing';
  const app='postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/ozzyl_billing';
  await connected(owner);
  if(suite==='emi'){
    // Dedicated schema tests expect a pre-existing unprivileged app login.
    const client=new pg.Client({connectionString:owner});
    await client.connect();
    try{await client.query("CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+appPassword+"'");}
    finally{await client.end();}
  }
  if(nativeShard||r10Mode||catalogMode){
    if(nativeShard){await assertFreePort(55493);await assertFreePort(55494);}
    docker(['run','--detach','--rm','--pull=never','--name',qaMailName,
      '--label',label,
      '--publish',nativeShard?'127.0.0.1:55493:8025':'127.0.0.1::8025',
      '--publish',nativeShard?'127.0.0.1:55494:1025':'127.0.0.1::1025',
      '--env','MP_MAX_MESSAGES=2500','axllent/mailpit:v1.30.4']);
    mailStarted=true;
    assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',qaMailName]),'electronics-disposable');
    if(r10Mode||catalogMode){
      const parsePort=(service)=>{
        const binding=docker(['port',qaMailName,service]);
        const match=/^127\.0\.0\.1:(\d+)$/.exec(binding);
        assert.ok(match,'QA_MAILPIT_LOOPBACK_ONLY');
        return Number(match[1]);
      };
      r10MailHttpPort=parsePort('8025/tcp');
      r10MailSmtpPort=parsePort('1025/tcp');
      assert.notEqual(r10MailHttpPort,r10MailSmtpPort);
      if(catalogMode){
        const evidence=await waitForLocalMailpit({smtpPort:r10MailSmtpPort,httpPort:r10MailHttpPort});
        console.log('A00_CATALOG_MAILPIT_READY '+JSON.stringify(evidence));
      }
    }
  }
  const [flag,path]=catalogMode?['OZZYL_RETAIL_BROWSER_QA','scripts/verify-retail-qa.ts']:nativeShard||r10Mode ?
    ['OZZYL_RETAIL_NATIVE_QA_SHARD','scripts/verify-retail-qa.ts'] : suites[suite];
  const env={...process.env,
    NODE_ENV:'test',
    DATABASE_OWNER_URL:owner,
    DATABASE_URL:app,
    DATABASE_APP_PASSWORD:appPassword,
    AUTH_CONTROL_DATABASE_URL:'',
    AUTH_SESSION_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',
    COMMERCE_CAPABILITY_DATABASE_URL:'',
    G10_EXCHANGE_DATABASE_URL:'',
    CONSENT_WRITER_DATABASE_URL:'',
    DEALER_DATABASE_URL:'',
    OZZYL_SHOWROOM_EMI_ENABLED:'false',
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'0',
    OZZYL_CUSTOMER_INVOICE_ENABLED:'false',
    OZZYL_POS_SMS_OUTBOX_ENABLED:'false',
    POS_SMS_LIVE_ENABLED:'false',
    ...(nativeShard?{SMTP_URL:'smtp://127.0.0.1:55494',SMTP_FROM:'QA <qa@example.invalid>',EMAIL_PROVIDER:'smtp'}:{}),
    ...(r10Mode||catalogMode?{SMTP_URL:'smtp://127.0.0.1:'+r10MailSmtpPort,
      SMTP_FROM:'QA <qa@example.invalid>',EMAIL_PROVIDER:'smtp',
      OZZYL_QA_MAILPIT_HTTP_PORT:String(r10MailHttpPort)}:{}),
    ...(nativeShard||r10Mode||catalogMode?{OZZYL_QA_PG_SOURCE_CONTAINER:name}:{}),
    ...(nativeShard?.[2]?{OZZYL_RETAIL_NATIVE_QA_PART:nativeShard[2].toUpperCase()}:{}),
    ...(r10Mode?{OZZYL_RETAIL_NATIVE_QA_PART:'B',OZZYL_RETAIL_NATIVE_QA_FOCUS:'R10',
      R10_BROWSER_QA:suite==='r10-browser'?'1':'0',
      R10_SPECIALIZED_QA:suite==='r10-specialized'?'1':'0'}:{}),
    OZZYL_ANDROID_INVENTORY_QA:suite==='android-inventory'?'YES':'NO',
    ...(localInventoryQa?{OZZYL_ANDROID_INVENTORY_PG_CONTAINER:name,OZZYL_ANDROID_INVENTORY_PG_PORT:String(port)}:{}),
    [flag]:catalogMode?'catalog-import':nativeShard ? nativeShard[1]+'/6' : r10Mode?'6/6':suite==='emi'?'1':suite==='audit'?'1':'YES',
    ...(dynamicEmiPort?{EMI_QA_CONTAINER:name,EMI_QA_PORT:String(port)}:{}),
    ORDER_AGENT01_QA_PORT:'55492'};
  const args=(path.startsWith('scripts/')||suite==='elec06'||nativeShard||r10Mode)?
     ['--import','tsx',path]:['--import','tsx','--test',path];
  const result=spawnSync(process.execPath,args,{
    cwd:process.cwd(),env,encoding:'utf8',timeout:110000,
    maxBuffer:5*1024*1024
  });
  const out=String(result.stdout??'');
  const summary=out.split('\n').filter(s=>/^(# pass|# fail|# skipped|not ok|ok [0-9]+|# Subtest:|ELEC06_(PASS|FAIL|SETUP_FAIL))/.test(s));
  for(const line of summary)console.log(line);
  if(result.status!==0){
    const combined=out+'\n'+String(result.stderr??'');
    const lines=combined.split('\n');
    const failures=lines.map((line,i)=>({line,i})).filter(x=>/^not ok\s+[0-9]+\s+-/.test(x.line.trim()));
    for(const failed of failures)console.error('A00_NATIVE_FAILED_TEST '+lines.slice(failed.i,failed.i+37).join('\n').slice(0,6500));
    const restoreFailures=lines.filter(s=>/verify-retail-restore|restore verification failed|Restored |restore container|pg_restore|Source NOLOGIN|missing role|fingerprint mismatch|Policy|Error:|error:|ERROR:/.test(s));
    if(restoreFailures.length)console.error('A00_RESTORE_DIAGNOSTIC '+restoreFailures.slice(-55).join('\n').slice(-8500));
    console.error('A00_ELECTRONICS_DISPOSABLE_FAILED suite='+suite+' status='+
      String(result.status)+' details='+out.slice(-700)+
      ' stderr='+String(result.stderr??'').slice(-400));
    process.exitCode=1;
  }else{
    if(catalogMode){
      assert.match(out,/ISOLATED RETAIL QA: PASS/);
      assert.match(out,/1 passed/,'Original authenticated CSV browser test must run and pass');
      assert.match(out,/# fail 0/);
      console.log('A00_CATALOG_AUTHENTICATED_BROWSER_PASS');
    }else if(nativeShard||r10Mode){
      assert.match(out,/ISOLATED RETAIL QA: PASS/,'Full isolated QA shard must complete');
      assert.match(out,/# pass [1-9]/,'Full QA must execute real tests');
      assert.match(out,/# fail 0/,'Full QA shard must have no failure');
      if(r10Mode){
        assert.match(out,/NATIVE QA SHARD 6\/6 — 1\/291 test files/);
        console.log('AGENT5_R10_FOCUSED_'+(suite==='r10-browser'?'CHROMIUM':'SPECIALIZED')+'_PASS');
      }
    }else if(suite==='android-inventory'){
      const line=out.split('\n').find(l=>l.includes('"status":"ANDROID_REAL_INVENTORY_QA_PASS"'));
      assert.ok(line,'actual Android native inventory integration must pass');
      const e=JSON.parse(line);
      assert.equal(e.androidInstrumented,'1/1');assert.equal(e.verifiedUsers,3);assert.equal(e.isolatedShops,2);
      assert.equal(e.events,4);assert.equal(e.other_events,0);assert.equal(e.counts,1);assert.equal(e.variants,1);assert.equal(e.stock,'9');assert.equal(e.invoices,0);assert.equal(e.noProductionChanges,true);
      assert.match(out,/PASS disposed QA database/);
      console.log('A00_ANDROID_REAL_INVENTORY_EVIDENCE '+JSON.stringify(e));
    }else if(suite==='android-real'){
      const resultLine=out.split('\n').find(line=>
        line.includes('"status":"ANDROID_REAL_FASTIFY_QA_PASS"'));
      assert.ok(resultLine,'Actual Android emulator HTTP + isolated Fastify/PG18 must pass');
      const evidence=JSON.parse(resultLine);
      assert.equal(evidence.androidInstrumented,'2/2',
        'Both real native Android integration tests must execute');
      assert.equal(evidence.postedInvoices,3,
        'Owner, cashier and React Android UI must commit three exact invoices');
      assert.equal(evidence.verifiedUsers,3);
      assert.equal(evidence.isolatedShops,2);
      assert.equal(evidence.noProductionChanges,true);
      assert.match(out,/PASS disposed QA database/,
        'Android real Fastify synthetic DB must be removed');
      console.log('A00_ANDROID_REAL_FASTIFY_EVIDENCE '+JSON.stringify(evidence));
    }else if(suite==='skipped-acceptance'){
      assert.match(out,/A00_PREVIOUSLY_SKIPPED_ACCEPTANCE_EXECUTED/);
      const totals=[...out.matchAll(/^# pass (\d+)$/gm)].map(m=>Number(m[1]));
      assert.deepEqual(totals,[4,1]);
      assert.deepEqual([...out.matchAll(/^# skipped (\d+)$/gm)].map(m=>Number(m[1])),[0,0]);
      assert.deepEqual([...out.matchAll(/^# fail (\d+)$/gm)].map(m=>Number(m[1])),[0,0]);
    }else if(suite==='ri57'){
      assert.match(out,/A00_RI05_RI07_PG18_PASS/);
      assert.match(out,/A00_RI05_RI07_DISPOSABLE_DATABASE_DROPPED/);
      console.log(out.split('\n').filter(line=>/A00_RI05_RI07|A00_REAL_DB|CORE_TESTS/.test(line)).join('\n'));
    }else if(suite==='g13'){
      assert.match(out,/G13 PG18 ISOLATED QA PASS/);
      assert.match(out,/# fail 0/);
      assert.match(out,/# skipped 0/);
    }else if(suite==='margin'){
      assert.match(out,/AGENT07_DISPOSABLE_PG18_ALL_PASS/);
      assert.match(out,/AGENT07_DISPOSABLE_PG18_DROPPED/);
      assert.match(out,/# pass 1\b/);
      assert.match(out,/# skipped 0\b/);
      console.log(out.split('\n').filter(line=>line.includes('REAL_PG18')||line.includes('AGENT07_DISPOSABLE_PG18')).join('\n'));
    }else if(suite==='media'){
      const evidence=out.split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean);
      const result=evidence.find(item=>item.status==='PASS');
      assert.ok(result&&result.pass>0&&result.fail===0&&result.skipped===0);
      assert.ok(evidence.some(item=>item.randomR02DatabaseRemoved===true));
      console.log('A00_R02_MEDIA_EVIDENCE '+JSON.stringify(result));
    }else if(suite==='g02'||suite==='smartpack'){
      assert.match(out,suite==='g02'?/\[agent05\] PG18 PASS; 1 focused suites/:/\[Smart Pack PG18\] PASS;/);
      assert.deepEqual([...out.matchAll(/^# pass (\d+)$/gm)].map(m=>Number(m[1])),[1]);
      assert.deepEqual([...out.matchAll(/^# fail (\d+)$/gm)].map(m=>Number(m[1])),[0]);
      assert.deepEqual([...out.matchAll(/^# skipped (\d+)$/gm)].map(m=>Number(m[1])),[0]);
    }else if(suite==='inventory'||suite==='storefront'){
      assert.match(out,suite==='inventory'?/\[Agent05 combined\] PASS/:/STOREFRONT_DISPOSABLE_PG_QA_PASS/);
      const totals=[...out.matchAll(/^# pass (\d+)$/gm)].map(m=>Number(m[1]));
      const fails=[...out.matchAll(/^# fail (\d+)$/gm)].map(m=>Number(m[1]));
      const skips=[...out.matchAll(/^# skipped (\d+)$/gm)].map(m=>Number(m[1]));
      assert.equal(totals.length,suite==='inventory'?4:1);
      assert.ok(totals.every(n=>n>0));
      assert.deepEqual(fails,totals.map(()=>0));
      assert.deepEqual(skips,totals.map(()=>0));
      console.log('DEDICATED_QA_COUNTS '+JSON.stringify({totals,fails,skips}));
    }else if(suite==='elec06'){
      const accepted=out.match(/ELEC06_PASS /g)?.length??0;
      assert.ok(accepted>=10,'Chromium + PG18 must pass at least 10 real checks');
      assert.doesNotMatch(out,/ELEC06_(FAIL|SETUP_FAIL)/,'No browser/PG failures allowed');
    }else{
      assert.match(out,/# pass [1-9]/,'Gated suite must execute at least one real test');
      assert.match(out,/# fail 0/,'Gated suite must have zero failures');
      assert.match(out,/# skipped 0/,'Gated suite must not skip any tests');
    }
    console.log('A00_ELECTRONICS_DISPOSABLE_PASS suite='+suite+' nativePG18=true');
  }
}finally{
  if(mailStarted){
    try{
      assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',qaMailName]),'electronics-disposable');
      docker(['rm','-f','-v',qaMailName]);
      console.log('A00_ELECTRONICS_MAIL_CLEANED suite='+suite);
    }catch(e){console.error('A00_MAIL_CLEANUP_FAILED '+String(e));process.exitCode=1;}
  }
  if(started){
    try{
      const actual=docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',name]);
      assert.equal(actual,'electronics-disposable');
      docker(['rm','-f','-v',name]);
      console.log('A00_ELECTRONICS_DISPOSABLE_CLEANED suite='+suite);
    }catch(e){
      console.error('A00_ELECTRONICS_DISPOSABLE_CLEANUP_FAILED name='+name+' '+String(e));
      process.exitCode=1;
    }
  }
}
