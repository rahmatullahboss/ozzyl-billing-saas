/**
 * Isolated POSTGRESQL 18 cashier receipt source/RLS gate.
 * Creates exactly one uniquely named disposable local QA database, migrates it
 * and issues synthetic READ-ONLY HTTP receipt requests against buildApp.inject.
 * No production/live database, no signup, email, checkout, or billing writes.
 * Usage: RECEIPT_PG18_QA=YES node --import tsx scripts/verify-receipt-cashier-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';

const enabled=process.env.RECEIPT_PG18_QA==='YES';
assert.ok(enabled&&!process.env.CI&&!process.env.GITHUB_ACTIONS&&process.env.NODE_ENV!=='production',
  'Explicit local-only PostgreSQL 18 QA consent required');
const dbName=process.env.RECEIPT_QA_DB;
const sample=process.env.RECEIPT_QA_PHASE;
const ownerBase=new URL(process.env.DATABASE_OWNER_URL??'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing');
const appBase=new URL(process.env.DATABASE_URL??'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing');
const validUrl=u=>u.hostname==='127.0.0.1'&&u.port==='55492';
assert.ok(validUrl(ownerBase)&&validUrl(appBase)&&ownerBase.username==='ozzyl_owner'&&appBase.username==='ozzyl_app',
  'Only the local QA PostgreSQL 18 instance on loopback port 55492 is permitted');
assert.equal(ownerBase.pathname,appBase.pathname);
const allowedName=/^ozzyl_receipt_qa_[a-f0-9]{16}$/;
if(sample) assert.ok(allowedName.test(dbName??''),'QA database name not isolated');
else assert.equal(ownerBase.pathname,'/ozzyl_billing','Refuse nonstandard source database');
const forDatabase=(base,name)=>{const u=new URL(base);u.pathname='/'+name;return u.toString();};
function run(args,env){
  const out=spawnSync(process.execPath,['--import','tsx',...args],{
    cwd:process.cwd(),env,encoding:'utf8',timeout:105000,maxBuffer:10*1024*1024
  });
  if(out.status!==0)throw Error('QA child step failed: '+args[0]+' ('+String(out.status??out.error?.code)+') '+(out.stderr??'').slice(-500));
  return out.stdout.trim();
}
async function verify(){
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:forDatabase(ownerBase,dbName)});
  const token=()=>randomBytes(24).toString('hex');
  const tokens={ownerA:token(),cashierA:token(),cashierA2:token(),ownerB:token()};
  let app=null;
  try{
    await owner.connect();
    const v=await owner.query("SELECT current_setting('server_version_num')::int AS version");
    assert.ok(v.rows[0].version>=180000&&v.rows[0].version<190000);
    const count=await owner.query('SELECT COUNT(*)::int AS n FROM schema_migrations');
    const {MIGRATION_FILES}=await import('../src/migration-manifest.js');
    assert.equal(count.rows[0].n,MIGRATION_FILES.length,'full manifest applied');
    const userIds={};
    for(const [key,display] of Object.entries({
      ownerA:'QA Owner A',cashierA:'QA Cashier A',cashierA2:'QA Cashier B',ownerB:'QA Owner B'
    })){
      const r=await owner.query(
        "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id",
        [key+'@receipt-qa.invalid',display,'!SYNTHETIC_ONLY!']
      );
      userIds[key]=r.rows[0].id;
      await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
        [createHash('sha256').update(tokens[key]).digest('hex'),userIds[key]]);
    }
    async function shop(ownerKey,name){
      const r=await owner.query(
        "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '30 days') RETURNING id",
        [name.toLowerCase().replaceAll(' ','-'),name,userIds[ownerKey]]);
      return r.rows[0].id;
    }
    const shopA=await shop('ownerA','Receipt QA A');
    const shopB=await shop('ownerB','Receipt QA B');
    for(const [shopId,key,role] of [[shopA,'ownerA','OWNER'],[shopA,'cashierA','CASHIER'],
      [shopA,'cashierA2','CASHIER'],[shopB,'ownerB','OWNER']]){
      await owner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,$3)",
        [shopId,userIds[key],role]);
    }
    async function invoice(shopId,cashierKey,no){
      const r=await owner.query(
        "INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_name,customer_phone) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [shopId,no,userIds[cashierKey],101330,101330,'Synthetic Customer','01700000000']);
      const id=r.rows[0].id;
      await owner.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor) VALUES($1,$2,1,'Synthetic Brick',1,101330,101330)",
        [shopId,id]);
      await owner.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',101330)",
        [shopId,id]);
      return id;
    }
    const a=await invoice(shopA,'cashierA',14);
    const a2=await invoice(shopA,'cashierA2',15);
    const b=await invoice(shopB,'ownerB',16);
    app=await buildApp();
    const get=async(key,shopId,id,suffix='/receipt')=>app.inject({
      method:'GET',url:'/api/shops/'+shopId+'/bills/'+id+suffix,
      headers:{'x-ozzyl-client':'1',cookie:'ozzyl_session='+tokens[key]}
    });
    const own=await get('cashierA',shopA,a);
    assert.equal(own.statusCode,200,'cashier can read own receipt');
    assert.equal(own.json().cashierName,'QA Cashier A');
    assert.equal(own.json().customerName,'Synthetic Customer');
    assert.equal(own.json().customerPhone,'01700000000');
    assert.equal(own.json().dueMinor,0);
    const ownerView=await get('ownerA',shopA,a,'');
    assert.equal(ownerView.statusCode,200);
    assert.equal(ownerView.json().cashierName,'QA Cashier A');
    const denyPeer=await get('cashierA2',shopA,a);
    assert.equal(denyPeer.statusCode,404,'cashier must not read peer invoice');
    const denyOther=await get('cashierA',shopB,b);
    assert.equal(denyOther.statusCode,403,'cashier must not read another tenant');
    const denyOwner=await get('ownerA',shopB,b);
    assert.equal(denyOwner.statusCode,403,'owner must not read another tenant');
    const peer=await get('cashierA2',shopA,a2);
    assert.equal(peer.statusCode,200,'other cashier can read own receipt');
    assert.equal(peer.json().cashierName,'QA Cashier B');
    const role=await owner.query("SELECT has_table_privilege('ozzyl_app','users','SELECT') AS users_select, "+
      "(SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.invoices'::regclass) AS forced");
    assert.equal(role.rows[0].users_select,true);
    assert.equal(role.rows[0].forced,true);
    const noScope=await pool.query('SELECT id FROM invoices WHERE shop_id=$1',[shopA]);
    assert.equal(noScope.rowCount,0,'RLS without transaction scope must not disclose invoice');
    console.log(JSON.stringify({status:'RECEIPT_PG18_API_RLS_PASS',tests:10,
      version:18,manifest:MIGRATION_FILES.length,exposedCustomer:true,authenticatedCashierName:true,
      crossTenantDenied:true,peerCashierDenied:true,noScopeRlsEmpty:true,
      productionDatabaseModified:false}));
  }finally{
    await app?.close().catch(()=>{});
    await pool.end().catch(()=>{});
    await owner.end().catch(()=>{});
  }
}
if(sample==='api'){
  await verify();
}else{
  const temp='ozzyl_receipt_qa_'+randomBytes(8).toString('hex');
  const admin=new pg.Client({connectionString:forDatabase(ownerBase,'postgres')});
  await admin.connect();
  let created=false;
  try{
    const ver=await admin.query("SELECT current_setting('server_version_num')::int AS version");
    assert.ok(ver.rows[0].version>=180000&&ver.rows[0].version<190000);
    await admin.query('CREATE DATABASE "'+temp+'"');
    created=true;
    const env={...process.env,NODE_ENV:'test',RECEIPT_QA_DB:temp,
      DATABASE_OWNER_URL:forDatabase(ownerBase,temp),
      DATABASE_URL:forDatabase(appBase,temp),
      APP_ORIGIN:'http://127.0.0.1:5175',
      DEALER_PLATFORM_ENABLED:'false',
      G11_COUPON_LEDGER_PRESENT:'false',
      G11_COUPON_MANAGEMENT_ENABLED:'false',
      G11_COUPON_POSTING_ENABLED:'false'};
    const migration=run(['src/migrate.ts'],env);
    assert.ok(migration.includes('"status":"MIGRATION_PASS"'), 'migrator incomplete');
    const report=run(['scripts/verify-receipt-cashier-pg18.mjs'],{...env,RECEIPT_QA_PHASE:'api'});
    assert.ok(report.includes('RECEIPT_PG18_API_RLS_PASS'),report.slice(-200));
    console.log(report.split('\n').at(-1));
  }finally{
    if(created){
      await admin.query('DROP DATABASE "'+temp+'" WITH (FORCE)');
    }
    await admin.end();
  }
}
