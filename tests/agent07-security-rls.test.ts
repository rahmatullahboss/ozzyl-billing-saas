import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import pg from 'pg';

/** A07-owned independent acceptance. Executable only via unique disposable
 * localhost database provisioned/dropped by scripts/verify-retail-qa.ts.
 * No access to shared QA, production or real merchant identities.
 */
test('A07: FORCE RLS / two-shop IDOR / migration025 / return replay / owner revocation',
  {timeout:60_000}, async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl), ownerUrl=new URL(config.ownerUrl);
  if(process.env.NODE_ENV!=='test'||process.env.OZZYL_INTEGRATION_QA!=='1'||
    config.production||appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
    appUrl.username!=='ozzyl_app'||ownerUrl.hostname!=='127.0.0.1'||
    ownerUrl.port!=='55492'||ownerUrl.username!=='ozzyl_owner'||
    appUrl.pathname!==ownerUrl.pathname||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))){
    t.skip('Requires independent local disposable PostgreSQL database');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool,scopedTx}=await import('../src/db.js');
  const app=await buildApp();
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  async function identity(label:string,role:'OWNER'|'CASHIER',shopId?:string){
    const id=randomUUID(), shop=shopId??randomUUID(), token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!A07_QA!',now())",
      [id,'a07-'+label+'-'+tag+'@example.invalid',label]);
    if(!shopId)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
      [shop,'a07-'+label+'-'+tag,label,id]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',[shop,id,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
    return {id,shop,cookie:'ozzyl_session='+token};
  }
  const a=await identity('ownerA','OWNER'),b=await identity('ownerB','OWNER');
  const cashier=await identity('cashierA','CASHIER',a.shop);
  const send=(method:'GET'|'POST',shop:string,suffix:string,cookie:string|undefined=a.cookie,body?:object,key?:string)=>
    app.inject({method,url:'/api/shops/'+shop+suffix,payload:body,
      headers:{'x-ozzyl-client':'1',...(cookie?{cookie}:{}),...(key?{'idempotency-key':key}:{})}});
  const futureDay=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);

  await t.test('non-privileged app role, FORCE RLS and append-only 025 grants',async()=>{
    const role=(await owner.query(
      "SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname='ozzyl_app'")).rows[0];
    assert.deepEqual(role,{rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false});
    const tables=['invoices','invoice_lines','invoice_payments','customers','catalog_products',
      'stock_movements','audit_events','refund_records','invoice_order_returns','invoice_order_return_lines'];
    const r=await owner.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relkind='r' AND relname=ANY($1::text[])",[tables]);
    assert.equal(r.rowCount,tables.length);
    assert.ok(r.rows.every(x=>x.relrowsecurity===true&&x.relforcerowsecurity===true));
    for(const table of ['invoice_order_returns','invoice_order_return_lines','refund_records']){
      const q=await owner.query('SELECT has_table_privilege($1,$2,\'SELECT\') AS sel,has_table_privilege($1,$2,\'INSERT\') AS ins,has_table_privilege($1,$2,\'UPDATE\') AS upd,has_table_privilege($1,$2,\'DELETE\') AS del',
        ['ozzyl_app',table]);
      assert.deepEqual(q.rows[0],{sel:true,ins:true,upd:false,del:false},table);
    }
    assert.equal((await pool.query('SELECT id FROM invoices')).rowCount,0);
    assert.equal((await pool.query('SELECT id FROM invoice_order_returns')).rowCount,0);
    await assert.rejects(()=>pool.query('SELECT * FROM schema_migrations'),
      (err:unknown)=>(err as {code:string}).code==='42501');
  });

  const product=await send('POST',a.shop,'/products',a.cookie,{
    name:'A07 stock '+tag,unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:3});
  assert.equal(product.statusCode,201,product.body);
  const productId=product.json().id as string;
  const orderBody={customer:{name:'A07 synthetic customer',phone:'01712345678'},
    lines:[{description:'A07 stock '+tag,quantity:'2',unitPriceMinor:5000,productId,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:futureDay,
    initialPayments:[{amountMinor:10000,method:'CASH',receivedOn:futureDay}]};
  const made=await send('POST',a.shop,'/orders',a.cookie,orderBody,randomUUID());
  assert.equal(made.statusCode,201,made.body);
  const invoiceId=made.json().order.invoiceId as string;
  const lineId=(await send('GET',a.shop,'/orders/'+invoiceId,a.cookie)).json().order.lineItems[0].id as string;
  const bBill=await send('POST',b.shop,'/bills',b.cookie,{
    customer:{name:'A07 synthetic customer B',phone:'01712345679'},
    lines:[{description:'Tenant B item',quantity:'1',unitPriceMinor:100}],
    payments:[{amountMinor:100,method:'CASH'}]},randomUUID());
  assert.equal(bBill.statusCode,201,bBill.body);
  const foreignLineId=(await owner.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
    [b.shop,bBill.json().id])).rows[0].id as string;

  await t.test('Owner B cannot read Owner A invoices, customer, payments, stock or reports',async()=>{
    const tables=['invoices','invoice_lines','invoice_payments','customers','catalog_products','stock_movements',
      'refund_records','audit_events','invoice_order_returns','invoice_order_return_lines'];
    for(const table of tables){
      const q=await scopedTx(b.shop,tx=>tx.query('SELECT count(*)::int AS n FROM '+table+' WHERE shop_id=$1',[a.shop]));
      assert.equal(q.rows[0].n,0,table);
    }
    assert.equal((await send('GET',a.shop,'/orders/'+invoiceId,b.cookie)).statusCode,403);
    assert.equal((await send('GET',b.shop,'/orders/'+invoiceId,b.cookie)).statusCode,404);
    assert.equal((await send('GET',a.shop,'/reports?from='+futureDay+'&to='+futureDay,b.cookie)).statusCode,403);
    assert.equal((await send('GET',a.shop,'/order-tracking/export.csv',b.cookie)).statusCode,403);
    assert.equal((await send('GET',b.shop,'/bills/'+invoiceId+'/receipt',b.cookie)).statusCode,404);
    assert.equal((await send('GET',a.shop,'/orders/'+invoiceId,'')).statusCode,401);
    assert.equal((await send('GET',a.shop,'/reports?from='+futureDay+'&to='+futureDay,cashier.cookie)).statusCode,403);
    assert.equal((await send('GET',a.shop,'/order-tracking/export.csv',cashier.cookie)).statusCode,403);
    assert.equal((await send('GET',a.shop,'/reports?from='+futureDay+'&to='+futureDay,a.cookie)).statusCode,200);
  });

  const returnBody={confirmed:true,scope:'FULL_UNDELIVERED',reason:'A07 verified synthetic return',
    expectedCreditMinor:10000,refundAmountMinor:10000,method:'MANUAL_BANK',reference:'A07-QA-ONLY'};
  await t.test('cross-shop/cashier return IDOR and synthetic overrefund fail closed',async()=>{
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',cashier.cookie,returnBody,randomUUID())).statusCode,403);
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',b.cookie,returnBody,randomUUID())).statusCode,403);
    assert.equal((await send('POST',b.shop,'/orders/'+invoiceId+'/returns',b.cookie,returnBody,randomUUID())).statusCode,404);
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,
      {...returnBody,refundAmountMinor:10001},randomUUID())).statusCode,409);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
      [a.shop,invoiceId])).rows[0].n,0);
  });

  await t.test('concurrent replay posts exactly one credit/refund/reservation release',async()=>{
    const key=randomUUID();
    const rs=await Promise.all([
      send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,returnBody,key),
      send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,returnBody,key)
    ]);
    assert.deepEqual(rs.map(r=>r.statusCode).sort((x,y)=>x-y),[200,201],rs.map(r=>r.body).join(' / '));
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,
      {...returnBody,reason:'Mutated replay payload'},key)).statusCode,409);
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,
      returnBody,randomUUID())).statusCode,409);
    assert.equal((await send('POST',a.shop,'/bills/'+invoiceId+'/void',a.cookie,
      {reason:'Void after full return'})).statusCode,409);
    for(const table of ['invoice_order_returns','refund_records']){
      assert.equal((await owner.query('SELECT count(*)::int AS n FROM '+table+' WHERE shop_id=$1 AND invoice_id=$2',
        [a.shop,invoiceId])).rows[0].n,1,table);
    }
    assert.deepEqual((await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[productId])).rows[0],
      {stock_on_hand:'3',reserved_pieces:'0'});
  });

  await t.test('migration025 composite FK and RLS deny forged cross-shop writes',async()=>{
    const ret=(await owner.query('SELECT id FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2',
      [a.shop,invoiceId])).rows[0].id as string;
    await assert.rejects(()=>scopedTx(a.shop,tx=>tx.query(
      'INSERT INTO invoice_order_return_lines(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces) VALUES($1,$2,$3,$4,1,0)',
      [a.shop,ret,invoiceId,foreignLineId])),(e:unknown)=>(e as {code:string}).code==='23503');
    await assert.rejects(()=>scopedTx(a.shop,tx=>tx.query(
      'INSERT INTO invoice_order_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor) VALUES($1,$2,$3,100,100)',
      [b.shop,bBill.json().id,a.id])),(e:unknown)=>(e as {code:string}).code==='42501');
    await assert.rejects(()=>scopedTx(a.shop,tx=>tx.query(
      'UPDATE invoice_order_returns SET credit_minor=1 WHERE shop_id=$1',[a.shop])),
      (e:unknown)=>(e as {code:string}).code==='42501');
    await assert.rejects(()=>scopedTx(a.shop,tx=>tx.query(
      'DELETE FROM invoice_order_return_lines WHERE shop_id=$1',[a.shop])),
      (e:unknown)=>(e as {code:string}).code==='42501');
    assert.equal((await scopedTx(b.shop,tx=>tx.query('SELECT id FROM invoice_order_returns WHERE shop_id=$1',[a.shop]))).rowCount,0);
    assert.equal((await scopedTx(b.shop,tx=>tx.query('SELECT invoice_line_id FROM invoice_order_return_lines WHERE shop_id=$1',[a.shop]))).rowCount,0);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM invoice_order_return_lines WHERE shop_id=$1 AND invoice_id=$2',
      [a.shop,invoiceId])).rows[0].n,1);
    assert.ok(lineId);
  });

  await t.test('stale sessions denied immediately after membership and subscription revocation',async()=>{
    await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[a.shop,a.id]);
    assert.equal((await send('GET',a.shop,'/orders/'+invoiceId,a.cookie)).statusCode,403);
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,returnBody,randomUUID())).statusCode,403);
    assert.equal((await send('GET',b.shop,'/bills/'+bBill.json().id+'/receipt',b.cookie)).statusCode,200);
    await owner.query('UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2',[a.shop,a.id]);
    await owner.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[a.shop]);
    assert.equal((await send('POST',a.shop,'/orders/'+invoiceId+'/returns',a.cookie,returnBody,randomUUID())).statusCode,403);
  });
});
