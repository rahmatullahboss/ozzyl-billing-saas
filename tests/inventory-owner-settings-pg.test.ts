import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';

test('G07/G08 audited Owner Settings: restricted writer, CAS/replay, RLS and live route gating',{
  skip:process.env.OPS01_INVENTORY_OWNER_QA!=='YES',timeout:95_000
},async()=>{
  const base=new URL(process.env.DATABASE_OWNER_URL??'');
  const appUrl=new URL(process.env.DATABASE_URL??'');
  assert.equal(process.env.NODE_ENV,'test');
  for(const u of [base,appUrl]){
    assert.equal(u.hostname,'127.0.0.1');
    assert.equal(u.port,'55499');
    assert.equal(u.pathname,'/ozzyl_billing');
  }
  assert.equal(base.username,'ozzyl_owner');
  assert.equal(appUrl.username,'ozzyl_app');
  const image=spawnSync('docker',['inspect','--format',
    '{{.Config.Image}}|{{index .Config.Labels "com.ozzyl.disposable-qa"}}|{{json .HostConfig.PortBindings}}',
    'ozzyl-ops01-inventory-owner-pg18-qa'],{encoding:'utf8',timeout:8000});
  assert.equal(image.status,0);
  assert.match(image.stdout,/^postgres:18-alpine\|ops01-inventory-owner\|/);
  assert.match(image.stdout,/"HostIp":"127.0.0.1","HostPort":"55499"/);

  const admin=new pg.Client({connectionString:base.toString()});
  await admin.connect();
  const tag=randomBytes(6).toString('hex');
  const login='inv_cap_qa_'+tag,password=randomBytes(16).toString('hex');
  await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD \''+password+'\'');
  await admin.query('GRANT ozzyl_commerce_capability_writer TO "'+login+
    '" WITH INHERIT TRUE,SET FALSE,ADMIN FALSE');
  const restricted=new URL(appUrl);restricted.username=login;restricted.password=password;
  process.env.COMMERCE_CAPABILITY_DATABASE_URL=restricted.toString();
  process.env.ENABLE_G07_CYCLE_COUNT='true';
  process.env.ENABLE_G08_PRODUCT_VARIANTS='true';
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const api=await buildApp();
  await api.ready();
  try{
    const rls=(await admin.query(`SELECT relname,relrowsecurity,relforcerowsecurity
      FROM pg_class WHERE relname IN ('inventory_shop_module_preferences',
      'inventory_shop_module_events','inventory_shop_module_commands')`)).rows;
    assert.equal(rls.length,3);
    assert.ok(rls.every(r=>r.relrowsecurity===true&&r.relforcerowsecurity===true));
    const grants=(await admin.query(`SELECT
      has_table_privilege('ozzyl_app','inventory_shop_module_preferences','UPDATE') AS app_update,
      has_table_privilege('ozzyl_app','inventory_shop_module_events','INSERT') AS app_events,
      has_function_privilege('ozzyl_app',
        'inventory_set_shop_module(uuid,uuid,text,boolean,bigint,text,text)','EXECUTE') AS app_command,
      has_table_privilege('ozzyl_commerce_capability_writer','memberships','SELECT') AS writer_memberships`)).rows[0];
    assert.deepEqual(grants,{app_update:false,app_events:false,
      app_command:false,writer_memberships:false});
    async function user(name:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await admin.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
        VALUES($1,$2,$3,'!QA!',now())`,
        [id,'inv-'+name+'-'+tag+'@example.invalid',name]);
      await admin.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '3 hours')`,[sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(name:string,ownerId:string){
      const id=randomUUID();
      await admin.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
        VALUES($1,$2,$3,$4,now()+interval '30 days')`,
        [id,'inv-'+name+'-'+tag,name,ownerId]);
      await admin.query(`INSERT INTO memberships(shop_id,user_id,role,active)
        VALUES($1,$2,'OWNER',true)`,[id,ownerId]);
      return id;
    }
    const ownerA=await user('ownerA'),ownerB=await user('ownerB'),
      cashier=await user('cashier');
    const shopA=await shop('a',ownerA.id),shopB=await shop('b',ownerB.id);
    await admin.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'CASHIER',true)`,[shopA,cashier.id]);
    process.env.OZZYL_G07_PILOT_SHOPS=shopA;
    process.env.OZZYL_G08_PILOT_SHOPS=shopA;
    const basePath=(shopId:string)=>'/api/shops/'+shopId+'/inventory/pilot-modules';
    const send=(who:{cookie:string}|null,method:'GET'|'PUT'|'POST',path:string,
      body?:object,key?:string)=>api.inject({method,url:path,
        headers:{...(who?{cookie:who.cookie}:{}),
          'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
        ...(body?{payload:body}:{})});
    const settings=basePath(shopA)+'/settings';
    const first=await send(ownerA,'GET',settings);
    assert.equal(first.statusCode,200,first.body);
    assert.equal(first.headers['cache-control'],'private, no-store');
    assert.equal(first.json().schemaReady,true);
    assert.equal(first.json().writerConfigured,true);
    assert.deepEqual(first.json().modules.map((m:{enabled:boolean;version:number})=>[
      m.enabled,m.version]),[[false,0],[false,0]]);
    assert.equal((await send(null,'GET',settings)).statusCode,401);
    assert.equal((await send(cashier,'GET',settings)).statusCode,403);
    assert.equal((await send(ownerB,'GET',settings)).statusCode,403);
    assert.equal((await send(ownerB,'GET',basePath(shopB)+'/settings')).json()
      .modules.every((m:{operatorEligible:boolean})=>!m.operatorEligible),true);
    assert.deepEqual((await send(ownerA,'GET',basePath(shopA))).json(),{g07:false,g08:false});
    assert.equal((await send(ownerA,'GET','/api/shops/'+shopA+'/stock-counts')).statusCode,404);
    const groupPath='/api/shops/'+shopA+'/variant-groups';
    assert.equal((await send(ownerA,'GET',groupPath)).statusCode,404);
    const command={enabled:true,expectedVersion:0,reason:'Owner approved inventory module pilot'};
    const key=randomUUID();
    assert.equal((await send(cashier,'PUT',settings+'/G07',command,randomUUID())).statusCode,403);
    assert.equal((await send(ownerB,'PUT',settings+'/G07',command,randomUUID())).statusCode,403);
    assert.equal((await send(ownerA,'PUT',settings+'/G07',command)).statusCode,422);
    const enabled=await send(ownerA,'PUT',settings+'/G07',command,key);
    assert.equal(enabled.statusCode,200,enabled.body);
    assert.deepEqual(enabled.json(),{module:'G07',enabled:true,version:1,replayed:false});
    assert.equal((await send(ownerA,'PUT',settings+'/G07',command,key)).json().replayed,true);
    assert.equal((await send(ownerA,'PUT',settings+'/G07',{
      ...command,enabled:false},key)).statusCode,409);
    assert.equal((await send(ownerA,'PUT',settings+'/G07',command,randomUUID())).statusCode,409);
    assert.deepEqual((await send(ownerA,'GET',basePath(shopA))).json(),{g07:true,g08:false});
    const product=(await admin.query(`INSERT INTO catalog_products
      (shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
      VALUES($1,$2,$3,1000,true,true,7,'PCS') RETURNING id`,
      [shopA,'Inventory Count '+tag,'COUNT-'+tag])).rows[0].id;
    assert.equal((await send(ownerA,'GET','/api/shops/'+shopA+'/stock-counts/products/'+product+
      '/snapshot')).statusCode,200);
    const enabledG08=await send(ownerA,'PUT',settings+'/G08',command,randomUUID());
    assert.equal(enabledG08.statusCode,200,enabledG08.body);
    assert.equal((await send(ownerA,'GET',groupPath)).statusCode,200);
    const foreign=await send(ownerB,'PUT',basePath(shopB)+'/settings/G07',command,
      randomUUID());
    assert.equal(foreign.statusCode,409,foreign.body);
    // Revocation must stop future module operations; existing products remain.
    const disabled=await send(ownerA,'PUT',settings+'/G07',{
      enabled:false,expectedVersion:1,reason:'Owner disables the inventory pilot'},randomUUID());
    assert.equal(disabled.statusCode,200,disabled.body);
    assert.deepEqual((await send(ownerA,'GET',basePath(shopA))).json(),{g07:false,g08:true});
    assert.equal((await send(ownerA,'GET','/api/shops/'+shopA+'/stock-counts')).statusCode,404);
    assert.equal((await send(ownerA,'GET',groupPath)).statusCode,200);
    const history=await send(ownerA,'GET',settings+'/history');
    assert.equal(history.statusCode,200,history.body);
    assert.equal(history.json().events.length,3);
    assert.equal((await send(ownerB,'GET',settings+'/history')).statusCode,403);
    const counts=(await admin.query(`SELECT
      (SELECT count(*)::int FROM inventory_shop_module_preferences WHERE shop_id=$1) pref,
      (SELECT count(*)::int FROM inventory_shop_module_events WHERE shop_id=$1) events,
      (SELECT count(*)::int FROM inventory_shop_module_commands WHERE shop_id=$1) cmds`,
      [shopA])).rows[0];
    assert.deepEqual(counts,{pref:2,events:3,cmds:3});
    // Generic runtime login cannot directly forge a preference or call the
    // dedicated security-definer activation command, even with app.shop_id.
    const generic=new pg.Client({connectionString:appUrl.toString()});
    await generic.connect();
    try{
      await generic.query('BEGIN');
      await generic.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
      await assert.rejects(generic.query(`UPDATE inventory_shop_module_preferences
        SET enabled=true WHERE shop_id=$1 AND module='G07'`,[shopA]),
        (e:unknown)=>(e as {code?:string}).code==='42501');
      await generic.query('ROLLBACK');
      await generic.query('BEGIN');
      await generic.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
      await assert.rejects(generic.query(`SELECT inventory_set_shop_module(
        $1,$2,'G07',true,2,'generic-denied-key-1234','Forged generic app preference')`,
        [shopA,ownerA.id]),(e:unknown)=>(e as {code?:string}).code==='42501');
      await generic.query('ROLLBACK');
    }finally{await generic.end();}
    await assert.rejects(admin.query(`UPDATE inventory_shop_module_events
      SET reason='tampered' WHERE shop_id=$1`,[shopA]),/IMMUTABLE|immutable/i);
  }finally{
    await api.close();await pool.end();await admin.end();
  }
});
