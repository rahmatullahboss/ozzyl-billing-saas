import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

// Authenticated original Fastify/PG18 integration, never a production target.
test('historical cashier receipt is own-only, read-only and cannot authorize refund',async t=>{
  assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'Local non-CI QA only');
  const {config}=await import('../src/config.js');
  const a=new URL(config.databaseUrl),o=new URL(config.ownerUrl);
  const pg248=process.env.A00_PG248_HISTORICAL_RECEIPT_QA==='YES';
  const a01Fixture=a.port==='55492'&&/^\/ozzyl_r08_qa_[0-9a-f]{16}$/.test(a.pathname)&&o.username==='ozzyl_owner';
  const exactReviewFixture=pg248&&process.env.A00_COMBINED_DISPOSABLE_QA==='YES'
    &&process.env.NODE_ENV==='test'&&/^55\d{3}$/.test(a.port)
    &&a.port===process.env.G16_QA_PORT&&a.pathname==='/g16qa'&&o.username==='postgres';
  assert.ok(process.env.OZZYL_INTEGRATION_QA==='1'&&!config.production
    &&a.hostname==='127.0.0.1'&&o.hostname==='127.0.0.1'
    &&o.port===a.port&&a.pathname===o.pathname&&a.username==='ozzyl_app'
    &&(pg248?exactReviewFixture:a01Fixture),'Disposable QA DB required');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const app=await buildApp();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const version=await owner.query("SELECT current_setting('server_version_num')::int AS v");
  assert.ok(version.rows[0].v>=180000&&version.rows[0].v<190000);
  if(pg248){
    const proof=(await owner.query("SELECT current_database() AS db,(SELECT count(*)::int FROM schema_migrations) AS ledger,pg_get_functiondef('public.g16_serial_unit_custody_guard()'::regprocedure) AS guard")).rows[0];
    assert.equal(proof.db,'g16qa');
    assert.equal(proof.ledger,232);
    assert.match(proof.guard,/A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED/);
  }
  const shop=randomUUID(),otherShop=randomUUID();
  async function user(){
    const id=randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Receipt QA','!QA!',now())",[id,id+'@example.invalid']);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
    return {id,cookie:'ozzyl_session='+token};
  }
  const merchant=await user(),cashier=await user(),peer=await user(),foreign=await user();
  for(const [sid,u] of [[shop,merchant],[otherShop,foreign]] as const){
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,cashier_refunds_enabled) VALUES($1,$2,'Receipt QA',$3,now()+interval '7 days',true)",[sid,'receipt-qa-'+sid,u.id]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[sid,u.id]);
  }
  for(const u of [cashier,peer])await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,u.id]);
  function send(method:'GET'|'POST',suffix:string,cookie?:string,payload?:object,key?:string){
    return app.inject({method,url:'/api/shops/'+shop+suffix,payload,headers:{'x-ozzyl-client':'1',...(cookie?{cookie}:{}),...(key?{'idempotency-key':key}:{})}});
  }
  const post=await send('POST','/bills',cashier.cookie,{customer:{name:'Receipt QA Buyer',phone:'01712345678'},lines:[{description:'Receipt QA service',quantity:'1',unitPriceMinor:5000}],payments:[{method:'CASH',amountMinor:5000}]},randomUUID());
  assert.equal(post.statusCode,201,post.body);
  const currentId=post.json().id as string,currentPath='/bills/'+currentId+'/receipt';
  const current=await send('GET',currentPath,cashier.cookie);
  assert.equal(current.statusCode,200,current.body);
  assert.equal(current.json().refundAllowed,true);
  // Build the historical fixture with its immutable issue time at INSERT.
  // Never disable triggers or backdate a posted invoice with UPDATE.
  const oldDay=new Date(Date.now()+6*3600000-86400000).toISOString().slice(0,10);
  const sequence=await owner.query("UPDATE invoice_sequences SET last_number=last_number+1 WHERE shop_id=$1 RETURNING last_number",[shop]);
  assert.equal(sequence.rowCount,1,'invoice sequence exists after current bill');
  const historical=await owner.query(
    "INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at,customer_name,customer_phone) VALUES($1,$2,$3,5000,5000,($4::date + time '12:00') AT TIME ZONE 'Asia/Dhaka',$5,$6) RETURNING id",
    [shop,sequence.rows[0].last_number,cashier.id,oldDay,'Receipt QA Buyer','01712345678']
  );
  const id=historical.rows[0].id as string,receiptPath='/bills/'+id+'/receipt';
  await owner.query(
    "INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,unit_code) VALUES($1,$2,1,'Receipt QA service',1,5000,5000,'PCS')",
    [shop,id]
  );
  await owner.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',5000)",[shop,id]);
  const fingerprint=async()=> (await owner.query(
    "SELECT (SELECT row_to_json(i) FROM invoices i WHERE shop_id=$1 AND id=$2) invoice,(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM invoice_payments p WHERE shop_id=$1 AND invoice_id=$2) payments,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) refunds,(SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1 AND action='BILL_REFUND') refund_keys",[shop,id])).rows[0];
  const before=await fingerprint();
  const q='/my/bills?from='+oldDay+'&to='+oldDay;
  const history=await send('GET',q,cashier.cookie);
  assert.equal(history.statusCode,200,history.body);
  assert.ok(history.json().bills.some((b:{id:string})=>b.id===id));
  const old=await send('GET',receiptPath,cashier.cookie);
  assert.equal(old.statusCode,200,old.body);
  assert.equal(old.headers['cache-control'],'private, no-store');
  assert.equal(old.json().refundAllowed,false);
  assert.deepEqual(old.json().payments,current.json().payments);
  assert.equal(old.json().totalMinor,current.json().totalMinor);
  assert.equal((await send('GET','/bills/'+id,cashier.cookie)).statusCode,404);
  assert.equal((await send('GET',receiptPath,peer.cookie)).statusCode,404);
  assert.equal((await send('GET',receiptPath,foreign.cookie)).statusCode,403);
  assert.equal((await send('GET',receiptPath)).statusCode,401);
  const peerHistory=await send('GET',q,peer.cookie);
  assert.equal(peerHistory.statusCode,200,peerHistory.body);
  assert.ok(!peerHistory.json().bills.some((b:{id:string})=>b.id===id));
  assert.equal((await send('GET','/my/bills?from=2026-02-30&to=2026-03-01',cashier.cookie)).statusCode,422);
  assert.equal((await send('GET','/reports?from='+oldDay+'&to='+oldDay,cashier.cookie)).statusCode,403);
  const refund=await send('POST','/bills/'+id+'/refund',cashier.cookie,{confirmed:true,reason:'Historical QA denial',method:'CASH',expectedAmountMinor:5000},randomUUID());
  assert.equal(refund.statusCode,403,refund.body);
  assert.equal(refund.json().code,'SAME_DAY_ONLY');
  assert.equal((await send('POST','/bills/'+id+'/void',cashier.cookie,{reason:'Historical QA denial'})).statusCode,403);
  assert.deepEqual(await fingerprint(),before);
  const own=await send('GET',receiptPath,merchant.cookie);
  assert.equal(own.statusCode,200,own.body);
  assert.equal(own.json().refundAllowed,true);
});
