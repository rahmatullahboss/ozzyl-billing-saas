import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {FINANCE_INVARIANT_SQL,verifyRestoredFinanceIntegrity} from '../scripts/verify-finance-integrity.mjs';

test('F5: financial-integrity registry has distinct read-only count checks',async()=>{
  assert.equal(Object.keys(FINANCE_INVARIANT_SQL).length,7);
  for(const [name,sql] of Object.entries(FINANCE_INVARIANT_SQL)){
    assert.match(sql,/select\s+count\(\*\)::int\s+as\s+mismatches/i,name);
    assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE|INSERT|TRUNCATE|ALTER|DROP)\s/i,name);
  }
  const history:string[]=[];
  const client={query:async (sql:string)=>{
    history.push(sql);
    return {rows:[{mismatches:0}]};
  }};
  assert.deepEqual(await verifyRestoredFinanceIntegrity(client),{integrityChecks:7,allZero:true});
  assert.match(history[0],/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY$/);
  assert.equal(history.at(-1),'ROLLBACK');
  // The real SQL is sent verbatim, so use one deliberately nonzero count in
  // a mock client and verify the release gate fails closed.
  let n=0;
  await assert.rejects(verifyRestoredFinanceIntegrity({
    query:async(_sql:string)=>({rows:[{mismatches:++n===3?1:0}]})
  }),/RESTORED_FINANCE_INTEGRITY_FAILED/);
});

test('F5: real disposable PG catches payment and reservation drift, restores exact baseline', {timeout:40000}, async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl);
  const ownerUrl=new URL(config.ownerUrl);
  if(process.env.NODE_ENV!=='test'||config.production||
     appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
     appUrl.port!=='55492'||ownerUrl.port!=='55492'||
     appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'||
     !/^\/ozzyl_r08_qa_[a-f0-9]+$/.test(appUrl.pathname)||
     appUrl.pathname!==ownerUrl.pathname){
    t.skip('Only a disposable localhost-only PostgreSQL release database is allowed');
    return;
  }
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  t.after(()=>db.end());
  const actor=randomUUID(),shop=randomUUID(),invoice=randomUUID(),product=randomUUID(),tag=randomUUID().slice(0,12);
  await db.query(
    'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
    [actor,'f5-'+tag+'@example.invalid','Finance QA','synthetic-hash']
  );
  await db.query(
    "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
    [shop,'f5-'+tag,'QA Finance',actor]
  );
  await db.query(
    'INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,$2,1,$3,10000,10000)',
    [invoice,shop,actor]
  );
  await db.query(
    "INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',10000)",
    [shop,invoice]
  );
  await db.query(
    'INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,$3,$4,1500,true,4,0)',
    [product,shop,'QA Stock','F5-'+tag]
  );

  assert.equal((await verifyRestoredFinanceIntegrity(db)).allZero,true);
  await db.query('UPDATE invoices SET paid_minor=9999 WHERE id=$1',[invoice]);
  await assert.rejects(verifyRestoredFinanceIntegrity(db),/invoicePaymentMatch/);
  await db.query('UPDATE invoices SET paid_minor=10000 WHERE id=$1',[invoice]);
  // The live forward-only schema already forbids overpayment at the row
  // level. A direct alternate writer must fail before creating bad history.
  await assert.rejects(
    db.query('UPDATE invoices SET paid_minor=10001 WHERE id=$1',[invoice]),
    (error:unknown)=>(error as {code?:string}).code==='23514'
  );
  assert.equal((await verifyRestoredFinanceIntegrity(db)).allZero,true);

  await db.query('UPDATE catalog_products SET reserved_pieces=1 WHERE id=$1',[product]);
  await assert.rejects(verifyRestoredFinanceIntegrity(db),/productReservations/);
  await db.query('UPDATE catalog_products SET reserved_pieces=0 WHERE id=$1',[product]);
  assert.equal((await verifyRestoredFinanceIntegrity(db)).integrityChecks,7);

  // Tracked credit order: reservation can be correct while delivery history
  // is silently wrong. The handover-vs-line check must catch that drift.
  const order=randomUUID(),line=randomUUID();
  await db.query(`INSERT INTO invoices
    (id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,
      customer_name,customer_phone,handover_method,delivery_stage)
    VALUES($1,$2,2,$3,2000,0,true,'QA Customer','+8801712345678','PICKUP_LATER','PENDING')`,
    [order,shop,actor]);
  await db.query(`INSERT INTO invoice_lines
    (id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
      product_id,requires_delivery,reserved_pieces)
    VALUES($1,$2,$3,1,'QA Credit Stock',2,1000,2000,$4,true,2)`,
    [line,shop,order,product]);
  await db.query('UPDATE catalog_products SET reserved_pieces=2 WHERE id=$1',[product]);
  assert.equal((await verifyRestoredFinanceIntegrity(db)).allZero,true);

  await db.query('UPDATE invoice_lines SET delivered_quantity=1 WHERE id=$1',[line]);
  await assert.rejects(verifyRestoredFinanceIntegrity(db),/deliveredHandoverAgreement/);
  await db.query('UPDATE invoice_lines SET delivered_quantity=0 WHERE id=$1',[line]);

  const hand=await db.query(`INSERT INTO invoice_handovers
    (shop_id,invoice_id,handed_over_on,actor_user_id)
    VALUES($1,$2,'2026-11-07',$3) RETURNING id`,[shop,order,actor]);
  await db.query(`INSERT INTO invoice_handover_lines
    (shop_id,handover_id,invoice_line_id,quantity)
    VALUES($1,$2,$3,1)`,[shop,hand.rows[0].id,line]);
  await db.query('UPDATE invoice_lines SET delivered_quantity=1,reserved_pieces=1 WHERE id=$1',[line]);
  await db.query('UPDATE catalog_products SET reserved_pieces=1 WHERE id=$1',[product]);
  assert.equal((await verifyRestoredFinanceIntegrity(db)).integrityChecks,7,
    'valid partial fulfillment and remaining reservations reconcile');
});
