import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {calculateBillDiscount,parseDiscountPercent} from '../src/bill-discount.js';

test('discount exact integer arithmetic, fixed and percentage bounds',()=>{
  assert.deepEqual(calculateBillDiscount(101330),{subtotalMinor:101330,discountMinor:0,netSubtotalMinor:101330,discountMode:'NONE',discountRateBps:0});
  assert.deepEqual(calculateBillDiscount(101330,{mode:'FIXED',amountMinor:5000}),{subtotalMinor:101330,discountMinor:5000,netSubtotalMinor:96330,discountMode:'FIXED',discountRateBps:0});
  assert.deepEqual(calculateBillDiscount(101330,{mode:'PERCENT',rateBps:1250}),{subtotalMinor:101330,discountMinor:12666,netSubtotalMinor:88664,discountMode:'PERCENT',discountRateBps:1250});
  assert.equal(parseDiscountPercent('5.5'),550);
  assert.equal(parseDiscountPercent('100'),10000);
  for(const value of ['100.01','20.001','abc','-5','1e2'])assert.throws(()=>parseDiscountPercent(value));
  assert.throws(()=>calculateBillDiscount(100,{mode:'FIXED',amountMinor:101}));
  assert.throws(()=>calculateBillDiscount(100,{mode:'PERCENT',rateBps:10001}));
});

test('full invoice discount: posting, immutable evidence, replay, rejected over-discount and original stock', {timeout:45000},async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(config.production || process.env.OZZYL_INTEGRATION_QA!=='1' ||
    !/^ozzyl_r08_qa_[a-f0-9]{16}$/.test(appUrl.pathname.slice(1)) ||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'){
    t.skip('Only disposable local QA database');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  const app=await buildApp();
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  const id=randomUUID(),shopId=randomUUID(),token=randomUUID()+randomUUID();
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Discount Owner QA','!QA!',now())",[id,'discount-'+tag+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",[shopId,'discount-'+tag,'Discount QA',id]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,id]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
  const headers={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','content-type':'application/json'};
  async function send(method:'POST'|'GET',path:string,body?:unknown,key?:string){
    return app.inject({method,url:'/api/shops/'+shopId+path,headers:{...headers,...(key?{'idempotency-key':key}:{})},payload:body as object|undefined});
  }
  const product=await send('POST','/products',{name:'Discount Test '+tag,sku:'DISC-'+tag,unitPriceMinor:101330,active:true,trackStock:true,initialStockPieces:7});
  assert.equal(product.statusCode,201,product.body);
  const prodId=product.json().id;
  const lines=[{description:'Discount Test '+tag,quantity:'1',unitPriceMinor:101330,productId:prodId}];
  const fixedPayload={customer:{name:'Discount QA Customer',phone:'01712345678'},lines,discount:{mode:'FIXED',amountMinor:5000},payments:[{method:'CASH',amountMinor:96330}]};
  const idem=randomUUID();
  const fixed=await send('POST','/bills',fixedPayload,idem);
  assert.equal(fixed.statusCode,201,fixed.body);
  assert.equal(fixed.json().totalMinor,96330);
  const repeated=await send('POST','/bills',fixedPayload,idem);
  assert.equal(repeated.statusCode,200,repeated.body);
  assert.equal(repeated.json().id,fixed.json().id);
  const mismatch=await send('POST','/bills',{...fixedPayload,discount:{mode:'FIXED',amountMinor:1000}},idem);
  assert.equal(mismatch.statusCode,409,mismatch.body);
  const receipt=await send('GET','/bills/'+fixed.json().id+'/receipt');
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().discountMinor,5000);
  assert.equal(receipt.json().discountMode,'FIXED');
  assert.equal(receipt.json().discountRateBps,0);
  assert.equal(receipt.json().totalMinor,96330);
  assert.equal(receipt.json().lines[0].lineTotalMinor,101330);
  assert.equal(receipt.json().payments[0].amountMinor,96330);
  const percent=await send('POST','/bills',{
    customer:fixedPayload.customer,lines,discount:{mode:'PERCENT',rateBps:1250},payments:[{method:'CASH',amountMinor:88664}]
  },randomUUID());
  assert.equal(percent.statusCode,201,percent.body);
  const pctReceipt=await send('GET','/bills/'+percent.json().id+'/receipt');
  assert.equal(pctReceipt.json().discountMinor,12666);
  assert.equal(pctReceipt.json().discountMode,'PERCENT');
  assert.equal(pctReceipt.json().discountRateBps,1250);
  const over=await send('POST','/bills',{customer:fixedPayload.customer,lines,discount:{mode:'FIXED',amountMinor:101331},payments:[{method:'CASH',amountMinor:0}]},randomUUID());
  assert.equal(over.statusCode,422,over.body);
  const wrongPayment=await send('POST','/bills',{...fixedPayload,payments:[{method:'CASH',amountMinor:101330}]},randomUUID());
  assert.equal(wrongPayment.statusCode,422,wrongPayment.body);
  const physical=await owner.query('SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,prodId]);
  assert.equal(Number(physical.rows[0].stock_on_hand),5);
  const snapshots=await owner.query('SELECT discount_minor,discount_mode,discount_rate_bps FROM invoices WHERE shop_id=$1 ORDER BY created_at',[shopId]);
  assert.equal(snapshots.rowCount,2);
  assert.deepEqual(snapshots.rows.map(row=>Number(row.discount_minor)).sort((a,b)=>a-b),[5000,12666]);
});
