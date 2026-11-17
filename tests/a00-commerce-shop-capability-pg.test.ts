import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';

test('A00 commerce 101: restricted owner-only, RLS, immutable audit, CAS and lost-ACK replay',
  {timeout:120_000},async t=>{
  if(process.env.OZZYL_A00_CAPABILITY_PG_QA!=='YES'){
    t.skip('Explicit disposable PG18 capability QA opt-in required');return;
  }
  const root=new URL(process.env.DATABASE_OWNER_URL??'');
  const appRoot=new URL(process.env.DATABASE_URL??'');
  if(process.env.NODE_ENV==='production'||root.hostname!=='127.0.0.1'||
    root.port!=='55492'||root.username!=='ozzyl_owner'||root.pathname!=='/ozzyl_billing'||
    appRoot.hostname!=='127.0.0.1'||appRoot.port!=='55492'||
    appRoot.username!=='ozzyl_app'||appRoot.pathname!=='/ozzyl_billing')
    throw Error('COMMERCE_QA_DISPOSABLE_PG18_LOCALHOST_ONLY');

  const hex=randomBytes(8).toString('hex');
  const name='ozzyl_commerce_qa_'+hex;
  const login='cap_qa_'+hex;
  const password=randomBytes(18).toString('hex');
  const adminUrl=new URL(root);adminUrl.pathname='/postgres';
  const ownerUrl=new URL(root);ownerUrl.pathname='/'+name;
  const appUrl=new URL(appRoot);appUrl.pathname='/'+name;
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
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl.toString(),
    DATABASE_URL:appUrl.toString(),DATABASE_APP_PASSWORD:appUrl.password,
    CASH_REFUND_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    AUTH_SESSION_DATABASE_URL:'',COMMERCE_CAPABILITY_DATABASE_URL:executorUrl.toString(),
    OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_ELECTRONICS_SERIAL_ENABLED:'0',
    OZZYL_POS_SMS_OUTBOX_ENABLED:'false',POS_SMS_LIVE_ENABLED:'false'};
  const migrate=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
    cwd:process.cwd(),env,encoding:'utf8',timeout:80_000,maxBuffer:4*1024*1024});
  assert.equal(migrate.status,0,'Migration rejected: '+String(migrate.stderr).slice(-1500));
  assert.match(migrate.stdout,/"MIGRATION_PASS"/);
  assert.match(migrate.stdout,/"ledgerEntries":87/);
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
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopA,ownerA]);
  const revoked=await request('PUT',url+'/WARRANTY','ownerA',
    {enabled:true,expectedVersion:0,reason:'Revoked owner must be rejected'},
    'revoked-owner-key-00001');
  assert.equal(revoked.statusCode,403,revoked.body);
  const total=await owner.query('SELECT count(*)::int AS n FROM commerce_shop_capabilities');
  assert.equal(total.rows[0].n,1);
});
