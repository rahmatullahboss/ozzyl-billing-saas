import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

test('measured order: reserve kilograms, hand over grams, exact stock and immutable unit snapshot',async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(config.production||!/^ozzyl_weight_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
    appUrl.port!=='55492'||ownerUrl.port!=='55492'||appUrl.pathname!==ownerUrl.pathname){
    t.skip('Measured QA only on its own disposable local database');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await owner.end();await pool.end();});
  const uid=randomUUID(),sid=randomUUID(),token=randomUUID()+randomUUID(),day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Weighted QA','!QA!',now())",[uid,uid+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Measured Shop',$3,now()+interval '7 days')",[sid,'measured-'+uid,uid]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[sid,uid]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(token).digest('hex'),uid]);
  const prefix='/api/shops/'+sid;
  const send=(method:'GET'|'POST'|'PATCH',suffix:string,payload?:object,key?:string)=>
    app.inject({method,url:prefix+suffix,payload,headers:{
      cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})}});
  const created=await send('POST','/products',{name:'মরিয়ম খেজুর',sku:'TRKD-DATES',unitPriceMinor:80000,
    trackStock:true,active:true,unitCode:'KG',initialStockQuantity:'5'});
  assert.equal(created.statusCode,201,created.body);
  const pid=created.json().id as string;
  const order=await send('POST','/orders',{
    customer:{name:'Weighted Test',phone:'01712345678'},
    lines:[{description:'মরিয়ম খেজুর',quantity:'0.750',unitPriceMinor:80000,productId:pid,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
    initialPayments:[{amountMinor:60000,method:'CASH',receivedOn:day}]
  },randomUUID());
  assert.equal(order.statusCode,201,order.body);
  const id=order.json().order.invoiceId as string;
  const line=order.json().order.lineItems[0].id as string;
  async function balance(){
    const result=await owner.query('SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',[sid,pid]);
    return result.rows[0] as {physical:number;reserved:number};
  }
  assert.deepEqual(await balance(),{physical:5000,reserved:750});
  const handover=await send('POST','/orders/'+id+'/handovers',{handedOverOn:day,
    items:[{invoiceLineId:line,quantity:'0.250'}]},randomUUID());
  assert.equal(handover.statusCode,200,handover.body);
  assert.deepEqual(await balance(),{physical:4750,reserved:500});
  const handover2=await send('POST','/orders/'+id+'/handovers',{handedOverOn:day,
    items:[{invoiceLineId:line,quantity:'0.500'}]},randomUUID());
  assert.equal(handover2.statusCode,200,handover2.body);
  assert.deepEqual(await balance(),{physical:4250,reserved:0});
  const snapshot=await owner.query('SELECT unit_code,quantity::text FROM invoice_lines WHERE shop_id=$1 AND id=$2',[sid,line]);
  assert.equal(snapshot.rows[0].unit_code,'KG');
  assert.equal(Number(snapshot.rows[0].quantity),0.75);
  const unsafe=await send('PATCH','/products/'+pid,{name:'মরিয়ম খেজুর',sku:'TRKD-DATES',unitPriceMinor:80000,active:true,trackStock:true,unitCode:'PCS'});
  assert.equal(unsafe.statusCode,409,unsafe.body);
  const adjustment=await send('POST','/products/'+pid+'/stock',{kind:'IN',quantity:'0.125',reason:'নতুন মাল এসেছে'},randomUUID());
  assert.equal(adjustment.statusCode,200,adjustment.body);
  assert.deepEqual(await balance(),{physical:4375,reserved:0});
  // Low-stock thresholds and damaged quantities are submitted as exact base units.
  const threshold=await send('PATCH','/products/'+pid+'/stock-alert',{minStockPieces:4500,lowStockEnabled:true});
  assert.equal(threshold.statusCode,200,threshold.body);
  assert.equal(threshold.json().product.unitCode,'KG');
  const alert=await send('GET','/stock-alerts');
  assert.equal(alert.statusCode,200,alert.body);
  assert.equal(alert.json().alerts.find((p:{id:string})=>p.id===pid)?.stockOnHand,4375);
  const damageKey=randomUUID();
  const damaged=await send('POST','/products/'+pid+'/damage',{quantity:125,reason:'একশো পঁচিশ গ্রাম নষ্ট'},damageKey);
  assert.equal(damaged.statusCode,200,damaged.body);
  assert.equal(damaged.json().afterPieces,4250);
  assert.deepEqual(await balance(),{physical:4250,reserved:0});
  const replay=await send('POST','/products/'+pid+'/damage',{quantity:125,reason:'একশো পঁচিশ গ্রাম নষ্ট'},damageKey);
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().replayed,true);
  assert.deepEqual(await balance(),{physical:4250,reserved:0});

  // Real cashier checkout: 5 kg, four differently weighed sales, one canonical stock.
  const loose=await send('POST','/products',{name:'খোলা মিষ্টি খেজুর',sku:'QA-LOOSE-KG',
    unitPriceMinor:80000,costPriceMinor:50000,trackStock:true,active:true,unitCode:'KG',initialStockQuantity:'5'});
  assert.equal(loose.statusCode,201,loose.body);
  const looseId=loose.json().id as string;
  for(const [quantity,amount] of [['0.100',8000],['0.200',16000],['0.500',40000],['1',80000]] as const){
    const payload={customer:{name:'Weight Buyer',phone:'01712345678'},
      lines:[{description:'খোলা মিষ্টি খেজুর',quantity,unitPriceMinor:80000,productId:looseId}],
      payments:[{method:'CASH',amountMinor:amount}]};
    const idem=randomUUID();
    const posted=await send('POST','/bills',payload,idem);
    assert.equal(posted.statusCode,201,posted.body);
    const same=await send('POST','/bills',payload,idem);
    assert.equal(same.statusCode,200,same.body);
    assert.equal(same.json().id,posted.json().id);
  }
  const remaining=await owner.query('SELECT stock_on_hand::int AS left FROM catalog_products WHERE shop_id=$1 AND id=$2',[sid,looseId]);
  assert.equal(remaining.rows[0].left,3200,'Five kilograms minus 100+200+500+1000 grams = 3.2 kg');
  const insight=await send('GET','/retail/analytics/insights?from='+day+'&to='+day);
  assert.equal(insight.statusCode,200,insight.body);
  assert.equal(insight.json().valuation.knownCostValueMinor,'160000','3.2 kg at 500 BDT/kg, never 3200x 500 BDT');
  assert.equal(insight.json().valuation.hasMeasuredStock,true);
  assert.equal(insight.json().hasMeasuredSales,true);
  assert.equal(insight.json().topProducts.find((p:{productId:string})=>p.productId===looseId)?.unitCode,'KG');
});
