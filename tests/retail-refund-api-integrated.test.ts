import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

test('Agent00 integrated HTTP refund: exactly-once stock, void 409, receipt, reports/CSV, analytics and DAMAGE', {timeout:60000}, async t=>{
  const {config}=await import('../src/config.js');
  if(process.env.OZZYL_INTEGRATION_QA!=='1' || config.production ||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(new URL(config.databaseUrl).pathname.slice(1)) ||
    new URL(config.ownerUrl).hostname!=='127.0.0.1' ||
    new URL(config.databaseUrl).port!=='55492'){
    t.skip('Strictly isolated local integration QA only');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  const app=await buildApp();
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  async function fixture(kind:string){
    const id=randomUUID(),shopId=randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!INTEGRATION_TEST!',now())",
      [id,kind+'-'+tag+'@example.invalid',kind]);
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
      [shopId,kind+tag,kind,id]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,id]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
    return {id,shopId,cookie:'ozzyl_session='+token};
  }
  const a=await fixture('retail-integration-a'),b=await fixture('retail-integration-b');
  function send(method:'GET'|'POST'|'PUT',shopId:string,suffix:string,cookie:string,body?:unknown,key?:string){
    return app.inject({method,url:'/api/shops/'+shopId+suffix,
      payload:body as object|undefined,headers:{
        cookie,'x-ozzyl-client':'1','content-type':'application/json',
        ...(key?{'idempotency-key':key}:{})
      }});
  }
  const product=await send('POST',a.shopId,'/products',a.cookie,{
    name:'Synthetic QA Product '+tag,sku:'QA-'+tag,unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:10
  });
  assert.equal(product.statusCode,201,product.body);
  const pid=product.json().id as string;
  const bill=await send('POST',a.shopId,'/bills',a.cookie,{
    customer:{name:'Refund QA Customer',phone:'01712345678'},
    lines:[{description:'Synthetic QA Product '+tag,quantity:'2',unitPriceMinor:5000,productId:pid}],
    payments:[{method:'CASH',amountMinor:10000}]
  },randomUUID());
  assert.equal(bill.statusCode,201,bill.body);
  const billId=bill.json().id as string;
  const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const initial=await send('GET',a.shopId,'/reports?from='+day+'&to='+day,a.cookie);
  assert.equal(initial.statusCode,200,initial.body);
  assert.equal(initial.json().count,1);
  assert.equal(initial.json().totalMinor,10000);
  const forbidden=await send('POST',a.shopId,'/bills/'+billId+'/refund',b.cookie,{
    confirmed:true,reason:'wrong tenant',method:'CASH',expectedAmountMinor:10000
  },randomUUID());
  assert.equal(forbidden.statusCode,403,forbidden.body);
  const expected={confirmed:true,reason:'Full refund for integration QA',method:'CASH',expectedAmountMinor:10000};
  const idem=randomUUID();
  const refund=await send('POST',a.shopId,'/bills/'+billId+'/refund',a.cookie,expected,idem);
  assert.equal(refund.statusCode,201,refund.body);
  assert.equal(refund.json().amountMinor,10000);
  assert.equal(refund.json().recordedOnly,true);
  assert.equal(refund.json().externalReversalExecuted,false);
  const replay=await send('POST',a.shopId,'/bills/'+billId+'/refund',a.cookie,expected,idem);
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().replayed,true);
  const second=await send('POST',a.shopId,'/bills/'+billId+'/refund',a.cookie,expected,randomUUID());
  assert.equal(second.statusCode,409,second.body);
  const voided=await send('POST',a.shopId,'/bills/'+billId+'/void',a.cookie,{reason:'Attempt void after refund'});
  assert.equal(voided.statusCode,409,voided.body);
  assert.equal(voided.json().code,'INVOICE_REFUNDED');
  const receipt=await send('GET',a.shopId,'/bills/'+billId+'/receipt',a.cookie);
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().status,'REFUNDED');
  assert.equal(receipt.json().refund.amountMinor,10000);
  assert.equal(receipt.json().payments[0].amountMinor,10000);
  const report=await send('GET',a.shopId,'/reports?from='+day+'&to='+day,a.cookie);
  assert.equal(report.statusCode,200,report.body);
  assert.equal(report.json().count,0);
  assert.equal(report.json().refundCount,1);
  assert.equal(report.json().refundedMinor,10000);
  assert.equal(report.json().totalMinor,0);
  const csv=await send('GET',a.shopId,'/reports/export.csv?from='+day+'&to='+day,a.cookie);
  assert.equal(csv.statusCode,200,csv.body);
  assert.ok(csv.body.includes('Refunded BDT'));
  assert.ok(csv.body.includes('"REFUNDED","10000","0","10000","0"'));
  const analytics=await send('GET',a.shopId,'/retail/analytics/insights?from='+day+'&to='+day,a.cookie);
  assert.equal(analytics.statusCode,200,analytics.body);
  assert.equal(analytics.json().topProducts.length,0);
  assert.equal(analytics.json().partialRefundSupport,'FULL_REFUNDS_EXCLUDED');
  const stock=await owner.query(
    "SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2",[a.shopId,pid]);
  assert.equal(Number(stock.rows[0].stock_on_hand),10);
  const movements=await owner.query(
    "SELECT kind,delta_pieces FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind IN ('SALE','REFUND') ORDER BY created_at,id",[a.shopId,pid]);
  assert.equal(movements.rowCount,2);
  assert.deepEqual(new Set(movements.rows.map(x=>x.kind)),new Set(['SALE','REFUND']));
  const audit=await owner.query(
    "SELECT action FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='BILL_REFUNDED'",[a.shopId,billId]);
  assert.equal(audit.rowCount,1);
  const damage=await send('POST',a.shopId,'/products/'+pid+'/damage',a.cookie,{quantity:1,reason:'Damaged after return'},randomUUID());
  assert.equal(damage.statusCode,200,damage.body);
  assert.equal(damage.json().afterPieces,9);
  const damageEvent=await owner.query("SELECT kind FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='DAMAGE'",[a.shopId,pid]);
  assert.equal(damageEvent.rowCount,1);
});
