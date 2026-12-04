import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

test('A00 commerce 101: restricted owner-only, RLS, immutable audit, CAS and lost-ACK replay',
  {timeout:120_000},async t=>{
  if(process.env.OZZYL_A00_CAPABILITY_PG_QA!=='YES'){
    t.skip('Explicit disposable PG18 capability QA opt-in required');return;
  }
  const root=new URL(process.env.DATABASE_OWNER_URL??'');
  const appRoot=new URL(process.env.DATABASE_URL??'');
  const reuse=process.env.OZZYL_CAPABILITY_USE_EXISTING_ISOLATED_DB==='YES';
  const local=reuse?
    root.port==='55998'&&root.pathname.startsWith('/ozzyl_billing_storefront_')&&
    /^[a-f0-9]{24}$/.test(root.pathname.slice('/ozzyl_billing_storefront_'.length)):
    root.port==='55492'&&root.pathname==='/ozzyl_billing';
  if(process.env.NODE_ENV!=='test'||root.hostname!=='127.0.0.1'||!local||
    root.username!=='ozzyl_owner'||appRoot.hostname!==root.hostname||
    appRoot.port!==root.port||appRoot.username!=='ozzyl_app'||
    appRoot.pathname!==root.pathname)
    throw Error('COMMERCE_QA_DISPOSABLE_PG18_LOCALHOST_ONLY');
  if(reuse){
    const proof=spawnSync('docker',['inspect','-f',
      '{{index .Config.Labels "ozzyl.qa"}}','ozzyl-storefront-publish-fresh-qa'],
      {encoding:'utf8',timeout:5000});
    const exposed=spawnSync('docker',['port',
      'ozzyl-storefront-publish-fresh-qa','5432/tcp'],{encoding:'utf8',timeout:5000});
    if(proof.status!==0||proof.stdout.trim()!=='storefront-publication-disposable'||
       exposed.status!==0||exposed.stdout.trim()!=='127.0.0.1:55998')
      throw Error('COMMERCE_QA_FRESH_CLUSTER_IDENTITY_REQUIRED');
  }

  const hex=randomBytes(8).toString('hex');
  const name='ozzyl_commerce_qa_'+hex;
  const login='cap_qa_'+hex;
  const password=randomBytes(18).toString('hex');
  const adminUrl=new URL(root);adminUrl.pathname='/postgres';
  const ownerUrl=new URL(root);if(!reuse)ownerUrl.pathname='/'+name;
  const appUrl=new URL(appRoot);if(!reuse)appUrl.pathname='/'+name;
  const executorUrl=new URL(appUrl);executorUrl.username=login;executorUrl.password=password;
  const admin=new pg.Client({connectionString:adminUrl.toString()});
  let owner:pg.Client|undefined;
  let api:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  let db:typeof import('../src/db.js')|undefined;
  let created=false,roleCreated=false;
  await admin.connect();
  t.after(async()=>{
    await api?.close().catch(()=>undefined);
    await db?.pool.end().catch(()=>undefined);
    await owner?.end().catch(()=>undefined);
    if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)').catch(()=>undefined);
    if(roleCreated)await admin.query('DROP ROLE "'+login+'"').catch(()=>undefined);
    await admin.end().catch(()=>undefined);
  });
  if(!reuse){await admin.query('CREATE DATABASE "'+name+'"');created=true;}
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl.toString(),
    DATABASE_URL:appUrl.toString(),DATABASE_APP_PASSWORD:appUrl.password,
    CASH_REFUND_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    AUTH_SESSION_DATABASE_URL:'',COMMERCE_CAPABILITY_DATABASE_URL:executorUrl.toString(),
    OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_ELECTRONICS_SERIAL_ENABLED:'0',
    OZZYL_POS_SMS_OUTBOX_ENABLED:'false',POS_SMS_LIVE_ENABLED:'false'};
  if(!reuse){
    const migrate=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
      cwd:process.cwd(),env,encoding:'utf8',timeout:80_000,maxBuffer:4*1024*1024});
    assert.equal(migrate.status,0,'Migration rejected: '+String(migrate.stderr).slice(-1500));
    assert.match(migrate.stdout,/"MIGRATION_PASS"/);
    assert.match(migrate.stdout,new RegExp('"ledgerEntries":'+MIGRATION_FILES.length+'(?:,|})'));
  }else{
    // The existing fresh-cluster runner already applied and replayed the
    // canonical manifest. Do not run it twice on a global role namespace.
    const probe=new pg.Client({connectionString:ownerUrl.toString()});
    await probe.connect();
    try{
      const installed=await probe.query<{total:number}>(
        'SELECT count(*)::int AS total FROM schema_migrations');
      assert.equal(installed.rows[0].total,MIGRATION_FILES.length);
    }finally{await probe.end();}
  }
  assert.equal(MIGRATION_FILES.at(-1),'251_shop_business_focus.sql');
  owner=new pg.Client({connectionString:ownerUrl.toString()});await owner.connect();
  const expected=['commerce_shop_capabilities','commerce_capability_events','commerce_capability_commands'];
  const rls=await owner.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
    WHERE relname=ANY($1::text[])`,[expected]);
  assert.equal(rls.rowCount,3);
  assert.ok(rls.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
  const permissions=(await owner.query(`SELECT
    has_function_privilege('ozzyl_app',
      'commerce_set_shop_capability(uuid,uuid,text,boolean,bigint,text,text)','EXECUTE')
      AS can_execute,
    has_table_privilege('ozzyl_app','commerce_shop_capabilities','UPDATE') AS can_update,
    has_table_privilege('ozzyl_commerce_capability_writer','memberships','SELECT')
      AS can_read_global_membership`)).rows[0];
  assert.deepEqual(permissions,{can_execute:false,can_update:false,can_read_global_membership:false});
  const role=(await owner.query(`SELECT rolcanlogin,rolinherit,rolsuper,rolbypassrls
     FROM pg_roles WHERE rolname='ozzyl_commerce_capability_writer'`)).rows[0];
  assert.deepEqual(role,{rolcanlogin:false,rolinherit:false,rolsuper:false,rolbypassrls:false});
  await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD \''
    +password+'\'');roleCreated=true;
  await admin.query('GRANT ozzyl_commerce_capability_writer TO "'+login+
    '" WITH INHERIT TRUE,SET FALSE,ADMIN FALSE');

  const [ownerA,ownerB,cashierA,shopA,shopB]=Array.from({length:5},()=>randomUUID());
  const sessions=new Map<string,string>();
  for(const [id,key]of [[ownerA,'ownerA'],[ownerB,'ownerB'],[cashierA,'cashier']]as const){
    const token=randomBytes(32).toString('base64url');
    sessions.set(key,'ozzyl_session='+token);
    await owner.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) '+
      'VALUES($1,$2,$3,$4,now())',
      [id,'commerce-'+key+'-'+hex+'@example.invalid',key,'synthetic-pass']);
    await owner.query('INSERT INTO sessions(token_hash,user_id,expires_at) '+
      "VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
  }
  for(const [shop,user,tag]of [[shopA,ownerA,'a'],[shopB,ownerB,'b']]as const){
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) "+
      "VALUES($1,$2,$3,$4,now()+interval '1 year')",
      [shop,'capability-'+tag+'-'+hex,'QA '+tag,user]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [shop,user]);
  }
  await owner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",
    [shopA,cashierA]);

  process.env.NODE_ENV='test';
  process.env.DATABASE_URL=appUrl.toString();
  process.env.DATABASE_OWNER_URL=ownerUrl.toString();
  process.env.DATABASE_APP_PASSWORD=appUrl.password;
  process.env.COMMERCE_CAPABILITY_DATABASE_URL=executorUrl.toString();
  process.env.OZZYL_SHOWROOM_EMI_ENABLED='false';
  const [{buildApp},database]=await Promise.all([
    import('../src/app.js'),import('../src/db.js')
  ]);db=database;api=await buildApp();
  const url='/api/shops/'+shopA+'/commerce/capabilities';
  const request=(method:'GET'|'PUT',path:string,key:string,payload?:unknown,idem?:string)=>
    api!.inject({method,url:path,headers:{
      cookie:sessions.get(key)??'','x-ozzyl-client':'1',
      ...(idem?{'idempotency-key':idem}:{})
    },payload:payload as object|undefined});
  const first=await request('GET',url,'ownerA');
  assert.equal(first.statusCode,200,first.body);
  assert.equal(first.json().schemaReady,true);
  assert.equal(first.json().capabilities.length,5);
  assert.ok(first.json().capabilities.every((p:{enabled:boolean;version:number})=>
    !p.enabled&&p.version===0),'every module is default OFF');
  // The server-synced business type is advisory and MUST NEVER switch on
  // installment, serial, warranty, SMS or customer invoice authorization.
  const focusUrl='/api/shops/'+shopA+'/onboarding/business-focus';
  const beforeFocus=await request('GET',focusUrl,'ownerA');
  assert.equal(beforeFocus.statusCode,200,beforeFocus.body);
  assert.deepEqual(beforeFocus.json(),{focus:'GENERAL',version:0,advisoryOnly:true});
  const pharmacyFocus=await request('PUT',focusUrl,'ownerA',{
    focus:'PHARMACY',expectedVersion:0
  });
  assert.equal(pharmacyFocus.statusCode,200,pharmacyFocus.body);
  assert.deepEqual(pharmacyFocus.json(),
    {focus:'PHARMACY',version:1,changed:true,advisoryOnly:true});
  const afterFocus=await request('GET',url,'ownerA');
  assert.equal(afterFocus.statusCode,200,afterFocus.body);
  assert.ok(afterFocus.json().capabilities.every((p:{enabled:boolean;version:number})=>
    !p.enabled&&p.version===0),'business focus cannot auto activate a feature');
  const otherFocus=await request('GET','/api/shops/'+shopB+'/onboarding/business-focus','ownerB');
  assert.deepEqual(otherFocus.json(),{focus:'GENERAL',version:0,advisoryOnly:true});
  assert.equal((await request('PUT',focusUrl,'cashier',{focus:'ONLINE',expectedVersion:1})).statusCode,403);
  assert.equal((await request('PUT',focusUrl,'ownerB',{focus:'ONLINE',expectedVersion:1})).statusCode,403);
  const noAuto=await owner.query('SELECT count(*)::int AS n FROM commerce_shop_capabilities');
  assert.equal(noAuto.rows[0].n,0);
  assert.equal((await request('GET',url,'ownerB')).statusCode,403);
  assert.equal((await request('GET',url,'cashier')).statusCode,403);
  assert.equal((await request('PUT',url+'/INSTALLMENTS','cashier',
    {enabled:true,expectedVersion:0,reason:'Approved shop installment pilot'},
    'cashier-attempt-key-0001')).statusCode,403);
  const key='owner-enrollment-key-00001';
  const input={enabled:true,expectedVersion:0,reason:'Owner requests installment pilot'};
  const activated=await request('PUT',url+'/INSTALLMENTS','ownerA',input,key);
  assert.equal(activated.statusCode,200,activated.body);
  assert.deepEqual(activated.json(),{capability:'INSTALLMENTS',enabled:true,version:1,replayed:false});
  const replay=await request('PUT',url+'/INSTALLMENTS','ownerA',input,key);
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().replayed,true);
  const wrong=await request('PUT',url+'/INSTALLMENTS','ownerA',
    {...input,enabled:false},key);
  assert.equal(wrong.statusCode,409,wrong.body);
  const stale=await request('PUT',url+'/INSTALLMENTS','ownerA',input,
    'owner-stale-new-key-00001');
  assert.equal(stale.statusCode,409,stale.body);
  const noProvider=await request('PUT',url+'/TRANSACTIONAL_SMS','ownerA',input,
    'owner-sms-new-key-00001');
  assert.equal(noProvider.statusCode,409,noProvider.body);
  assert.equal(noProvider.json().code,'COMMERCE_SMS_PROVIDER_NOT_CERTIFIED');
  const warranty=await request('PUT',url+'/WARRANTY','ownerA',input,
    'owner-warranty-new-key-00001');
  assert.equal(warranty.statusCode,409,warranty.body);
  assert.equal(warranty.json().code,'COMMERCE_WARRANTY_RUNTIME_NOT_CERTIFIED');
  const enabled=await request('GET',url,'ownerA');
  assert.equal(enabled.statusCode,200,enabled.body);
  const installment=enabled.json().capabilities.find((x:{id:string})=>x.id==='INSTALLMENTS');
  assert.equal(installment.enabled,true);
  assert.equal(installment.available,false,'shop enrollment cannot bypass global deployment OFF');
  assert.equal((await request('GET',url,'ownerB')).statusCode,403);
  const disable=await request('PUT',url+'/INSTALLMENTS','ownerA',
    {enabled:false,expectedVersion:1,reason:'Owner disables installment pilot'},
    'owner-disable-key-00001');
  assert.equal(disable.statusCode,200,disable.body);
  assert.equal(disable.json().version,2);
  const history=await request('GET',url+'/history','ownerA');
  assert.equal(history.statusCode,200,history.body);
  assert.equal(history.json().events.length,2);
  assert.equal(history.json().events[0].version,'2');
  const evidence=(await owner.query('SELECT count(*)::int AS n FROM commerce_capability_events WHERE shop_id=$1',[shopA])).rows[0];
  assert.equal(evidence.n,2,'replay and failed commands must not double-audit');

  // Real two-connection race: a lost acknowledgment or duplicate owner click
  // cannot create more than one mutation, command or immutable audit event.
  const concurrentKey='commerce-concurrent-same-key-00001';
  const concurrentBody={enabled:true,expectedVersion:0,
    reason:'Concurrent owner-approved invoice links'};
  const sameKeyResults=await Promise.all([
    request('PUT',url+'/DIGITAL_INVOICE','ownerA',concurrentBody,concurrentKey),
    request('PUT',url+'/DIGITAL_INVOICE','ownerA',concurrentBody,concurrentKey)
  ]);
  assert.deepEqual(sameKeyResults.map(x=>x.statusCode).sort(),[200,200],
    'duplicate pending commands must resolve to first commit and replay');
  assert.deepEqual(sameKeyResults.map(x=>x.json().replayed).sort(),[false,true],
    'exactly one request can create the change and the other must replay');
  const once=await owner.query(`SELECT
    (SELECT count(*)::int FROM commerce_capability_events
      WHERE shop_id=$1 AND capability='DIGITAL_INVOICE') AS events,
    (SELECT count(*)::int FROM commerce_capability_commands
      WHERE shop_id=$1 AND idem_key=$2) AS commands`,[shopA,concurrentKey]);
  assert.deepEqual(once.rows[0],{events:1,commands:1});

  // Two distinct keys with the same expectedVersion compete on the same
  // shop row lock. One must commit, one must fail stale; no lost update.
  const competingBody={enabled:false,expectedVersion:1,
    reason:'Two concurrent invoice disabling requests'};
  const distinct=await Promise.all([
    request('PUT',url+'/DIGITAL_INVOICE','ownerA',competingBody,
      'commerce-distinct-version-key-A0001'),
    request('PUT',url+'/DIGITAL_INVOICE','ownerA',competingBody,
      'commerce-distinct-version-key-B0001')
  ]);
  assert.deepEqual(distinct.map(x=>x.statusCode).sort(),[200,409],
    'CAS must reject exactly one concurrent competing version');
  const onceAgain=await owner.query(`SELECT version::int,enabled FROM
    commerce_shop_capabilities WHERE shop_id=$1 AND capability='DIGITAL_INVOICE'`,[shopA]);
  assert.deepEqual(onceAgain.rows[0],{version:2,enabled:false});
  const afterRace=await owner.query(`SELECT count(*)::int AS n
    FROM commerce_capability_events WHERE shop_id=$1`,[shopA]);
  assert.equal(afterRace.rows[0].n,4,
    'two owner changes plus two invoice changes; no extra audit from retries');

  const appDb=new pg.Client({connectionString:appUrl.toString()});
  await appDb.connect();
  try{
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await assert.rejects(appDb.query("UPDATE commerce_shop_capabilities SET enabled=true WHERE shop_id=$1",[shopA]),
      (e:unknown)=>(e as {code?:string}).code==='42501');
    await appDb.query('ROLLBACK');
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    const foreign=await appDb.query('SELECT * FROM commerce_shop_capabilities WHERE shop_id=$1',[shopA]);
    assert.equal(foreign.rowCount,0,'FORCE RLS denies cross-shop capability history');
    await appDb.query('ROLLBACK');
  }finally{await appDb.end();}
  await assert.rejects(owner.query('DELETE FROM commerce_capability_events WHERE shop_id=$1',[shopA]),
    (e:unknown)=>(e as {code?:string}).code==='23514');
  // Keep the membership row UPDATE uncommitted while an authorized
  // restricted DB writer tries to change the shop. Owner revocation must
  // win; the DEFiner's FOR SHARE membership read must wait, then deny.
  await owner.query('BEGIN');
  let raceClient:pg.Client|undefined;
  try{
    await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
      [shopA,ownerA]);
    raceClient=new pg.Client({connectionString:executorUrl.toString()});
    await raceClient.connect();
    await raceClient.query('BEGIN');
    await raceClient.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    const backend=(await raceClient.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
    const waiting=raceClient.query(`SELECT commerce_set_shop_capability(
      $1,$2,'DIGITAL_INVOICE',true,2,$3,$4)`,[
        shopA,ownerA,'revocation-race-key-0000001',
        'Concurrent owner revoked before new enrollment'
      ]).then(()=>({code:'UNEXPECTED_ALLOW'})).catch(e=>({
        code:(e as {code?:string}).code??'UNKNOWN'
      }));
    let locked=false;
    for(let i=0;i<40;i++){
      const activity=await admin.query(`SELECT wait_event_type FROM pg_stat_activity
        WHERE pid=$1`,[backend]);
      if(activity.rows[0]?.wait_event_type==='Lock'){locked=true;break;}
      await new Promise(r=>setTimeout(r,25));
    }
    assert.equal(locked,true,'writer must be waiting on the pending revocation');
    await owner.query('COMMIT');
    const outcome=await waiting;
    assert.equal(outcome.code,'42501',
      'the post-wait membership check must deny revoked owner');
    await raceClient.query('ROLLBACK');
  }catch(e){
    await owner.query('ROLLBACK').catch(()=>undefined);
    await raceClient?.query('ROLLBACK').catch(()=>undefined);
    throw e;
  }finally{await raceClient?.end().catch(()=>undefined);}
  const noRevokedAudit=await owner.query(`SELECT count(*)::int AS n FROM
    commerce_capability_events WHERE shop_id=$1 AND capability='DIGITAL_INVOICE'`,[shopA]);
  assert.equal(noRevokedAudit.rows[0].n,2,'rejected in-flight command must not audit or activate');
  const revoked=await request('PUT',url+'/WARRANTY','ownerA',
    {enabled:true,expectedVersion:0,reason:'Revoked owner must be rejected'},
    'revoked-owner-key-00001');
  assert.equal(revoked.statusCode,403,revoked.body);
  const total=await owner.query('SELECT count(*)::int AS n FROM commerce_shop_capabilities');
  assert.equal(total.rows[0].n,2,'exactly two authorized capability rows exist');
});
