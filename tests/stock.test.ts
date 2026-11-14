import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {config} from '../src/config.js';
import {pool,scopedTx} from '../src/db.js';
import {mailLink} from './mailpit.js';

test('PostgreSQL: tracked stock, immutable history, cross-shop scanners, concurrent bill and replay',async t=>{
  const app=await buildApp();
  const ownerDb=new pg.Client({connectionString:config.ownerUrl});
  await ownerDb.connect();
  t.after(async()=>{await app.close();await pool.end();await ownerDb.end();});
  const tag=randomUUID().slice(0,12),pass='Z'.repeat(18);
  const headers={'x-ozzyl-client':'1','content-type':'application/json'};
  async function send(method:'GET'|'POST'|'PATCH'|'PUT',url:string,payload?:unknown,cookie?:string,key?:string){
    return app.inject({method,url,payload:payload as object|undefined,headers:{...headers,...(cookie?{cookie}:{}),...(key?{'idempotency-key':key}:{})}});
  }
  async function register(label:string){
    const email=label+'-'+tag+'@example.invalid';
    const created=await send('POST','/api/auth/register',{email,password:pass,displayName:label,shopName:'Stock '+label});
    assert.equal(created.statusCode,201,created.body);
    const token=(await mailLink(email,'verify')).split('verify=')[1];
    const accepted=await send('POST','/api/auth/verify-email',{token});
    assert.equal(accepted.statusCode,200,accepted.body);
    return {id:created.json().shopId,cookie:String(accepted.headers['set-cookie']).split(';')[0]};
  }
  const a=await register('stocka'),b=await register('stockb');
  const path='/api/shops/'+a.id+'/products';
  const productInput={name:'ট্র্যাকড পানি',sku:'WATER',unitPriceMinor:3000,active:true,trackStock:true,initialStockPieces:10,
    manufacturerBarcodes:['036000291452','96385074']};
  const created=await send('POST',path,productInput,a.cookie);
  assert.equal(created.statusCode,201,created.body);
  const pid=created.json().id;
  assert.match(created.json().barcodeCode,/^O[0-9]{6,12}$/);
  const u=await send('POST',path,{name:'আনট্র্যাকড সেবা',sku:'',unitPriceMinor:2500,active:true},a.cookie);
  assert.equal(u.statusCode,201,u.body);
  const list=await send('GET',path,undefined,a.cookie);
  const original=list.json().products.find((p:{id:string})=>p.id===pid);
  assert.equal(original.stockOnHand,10);
  assert.equal(original.trackStock,true);
  assert.deepEqual(original.manufacturerBarcodes,['036000291452','96385074'].sort());
  assert.equal((await send('GET',path+'/scan/036000291452',undefined,a.cookie)).json().product.id,pid);
  assert.equal((await send('GET',path+'/scan/0036000291452',undefined,a.cookie)).json().product.id,pid);
  assert.equal((await send('GET',path+'/scan/96385074',undefined,a.cookie)).json().product.id,pid);
  assert.equal((await send('GET',path+'/scan/036000291453',undefined,a.cookie)).statusCode,422);
  assert.equal((await send('GET',path+'?search=036000291452',undefined,a.cookie)).json().products[0].id,pid);
  const duplicateGtins=await send('POST',path,{name:'অন্য পণ্য',sku:'OTHER-ALIAS',unitPriceMinor:100,manufacturerBarcodes:['036000291452']},a.cookie);
  assert.equal(duplicateGtins.statusCode,409,duplicateGtins.body);
  assert.equal((await send('POST',path,{name:'খারাপ কোড',sku:'BAD-GTIN',unitPriceMinor:100,manufacturerBarcodes:['036000291453']},a.cookie)).statusCode,422);
  // Alias edits are transactional, revocable and audited; stale labels must stop resolving.
  const aliasMutable=await send('POST',path,{name:'পরিবর্তনযোগ্য বারকোড',sku:'ALIAS-MUTABLE',unitPriceMinor:100,active:true,manufacturerBarcodes:['4006381333931']},a.cookie);
  assert.equal(aliasMutable.statusCode,201,aliasMutable.body);
  const aliasPid=aliasMutable.json().id;
  assert.equal((await send('GET',path+'/scan/4006381333931',undefined,a.cookie)).json().product.id,aliasPid);
  const removedAlias=await send('PATCH',path+'/'+aliasPid,{name:'পরিবর্তনযোগ্য বারকোড',sku:'ALIAS-MUTABLE',unitPriceMinor:100,active:true,manufacturerBarcodes:[]},a.cookie);
  assert.equal(removedAlias.statusCode,200,removedAlias.body);
  assert.equal((await send('GET',path+'/scan/4006381333931',undefined,a.cookie)).statusCode,404);
  const aliasAudits=await scopedTx(a.id,tx=>tx.query(
    "SELECT action FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='PRODUCT_MANUFACTURER_BARCODES_CHANGED'",[a.id,aliasPid]));
  assert.equal(aliasAudits.rowCount,2);
  const untracked=list.json().products.find((p:{id:string})=>p.id===u.json().id);
  assert.equal(untracked.stockOnHand,0);
  assert.equal(untracked.trackStock,false);
  assert.notEqual(original.barcodeCode,untracked.barcodeCode);
  const scan=await send('GET',path+'/scan/'+original.barcodeCode,undefined,a.cookie);
  assert.equal(scan.statusCode,200,scan.body);
  assert.equal(scan.json().product.id,pid);
  assert.equal((await send('GET',path+'/scan/'+original.barcodeCode,undefined,b.cookie)).statusCode,403);
  const foreign=await send('POST','/api/shops/'+b.id+'/products',{...productInput,name:'ভিন্ন দোকান'},b.cookie);
  assert.equal(foreign.statusCode,201,foreign.body);
  assert.equal((await send('GET','/api/shops/'+b.id+'/products/scan/036000291452',undefined,b.cookie)).json().product.id,foreign.json().id);
  assert.equal((await send('GET',path+'/scan/'+foreign.json().barcodeCode,undefined,a.cookie)).statusCode,404);
  assert.equal((await send('GET',path+'/scan/036000291452',undefined,b.cookie)).statusCode,403);
  const noAliasesWithoutScope=await pool.query('SELECT product_id FROM product_barcode_aliases WHERE shop_id=$1',[a.id]);
  assert.equal(noAliasesWithoutScope.rowCount,0);
  const noAliasesOtherShop=await scopedTx(b.id,tx=>tx.query('SELECT product_id FROM product_barcode_aliases WHERE shop_id=$1',[a.id]));
  assert.equal(noAliasesOtherShop.rowCount,0);
  const withoutScope=await pool.query('SELECT id FROM stock_movements WHERE shop_id=$1',[a.id]);
  assert.equal(withoutScope.rowCount,0);
  const otherScope=await scopedTx(b.id,async tx=>tx.query('SELECT id FROM stock_movements WHERE shop_id=$1',[a.id]));
  assert.equal(otherScope.rowCount,0);

  const staffEmail='stockcash-'+tag+'@example.invalid';
  const staff=await send('POST','/api/shops/'+a.id+'/staff',{email:staffEmail,displayName:'Cashier'},a.cookie);
  assert.equal(staff.statusCode,201,staff.body);
  const inviteToken=(await mailLink(staffEmail,'invite')).split('invite=')[1];
  const joined=await send('POST','/api/auth/invitation/accept',{token:inviteToken,password:pass});
  assert.equal(joined.statusCode,200,joined.body);
  const cashier=String(joined.headers['set-cookie']).split(';')[0];
  assert.equal((await send('PATCH',path+'/'+pid,{...productInput,initialStockPieces:undefined,manufacturerBarcodes:['96385074']},cashier)).statusCode,403);
  const adjust='/api/shops/'+a.id+'/products/'+pid+'/stock';
  assert.equal((await send('POST',adjust,{kind:'IN',quantity:3,reason:'প্রাপ্ত পণ্য'},cashier,randomUUID())).statusCode,403);
  assert.equal((await send('PATCH',path+'/'+pid,{...productInput,initialStockPieces:100},a.cookie)).statusCode,422);
  const moveBody={kind:'IN',quantity:3,reason:'গণনায় আরও তিনটি পাওয়া গেছে'};
  const moveKey=randomUUID();
  const moved=await send('POST',adjust,moveBody,a.cookie,moveKey);
  assert.equal(moved.statusCode,200,moved.body);
  assert.equal(moved.json().stockOnHand,13);
  const retryMove=await send('POST',adjust,moveBody,a.cookie,moveKey);
  assert.equal(retryMove.statusCode,200,retryMove.body);
  assert.equal(retryMove.json().replayed,true);
  const moveMismatch=await send('POST',adjust,{...moveBody,quantity:4},a.cookie,moveKey);
  assert.equal(moveMismatch.statusCode,409);
  const history=await send('GET',path+'/'+pid+'/stock-history',undefined,a.cookie);
  assert.equal(history.statusCode,200,history.body);
  assert.deepEqual(history.json().movements.map((x:{kind:string})=>x.kind).sort(),['IN','INITIAL']);
  assert.equal((await send('GET',path+'/'+pid+'/stock-history',undefined,cashier)).statusCode,403);

  const bill=(lines:{description:string;quantity:string;unitPriceMinor:number;productId?:string}[])=>({
    customer:{name:'QA Stock Buyer',phone:['017','98345726'].join('')},lines,payments:[{method:'CASH',amountMinor:lines.reduce((s,l)=>s+Number(l.quantity)*l.unitPriceMinor,0)}]
  });
  const invoiceInput=bill([{description:original.name,quantity:'2',unitPriceMinor:3000,productId:pid}]);
  const invoiceKey=randomUUID();
  const posted=await send('POST','/api/shops/'+a.id+'/bills',invoiceInput,cashier,invoiceKey);
  assert.equal(posted.statusCode,201,posted.body);
  const invId=posted.json().id;
  const replays=await Promise.all(Array.from({length:5},()=>send('POST','/api/shops/'+a.id+'/bills',invoiceInput,cashier,invoiceKey)));
  assert.ok(replays.every(r=>r.statusCode===200&&r.json().id===invId));
  const snap=await send('GET',path,undefined,a.cookie);
  assert.equal(snap.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,11);
  // Same name without productId remains free-text and cannot change stock.
  const free=await send('POST','/api/shops/'+a.id+'/bills',bill([{description:original.name,quantity:'1',unitPriceMinor:3000}]),cashier,randomUUID());
  assert.equal(free.statusCode,201,free.body);
  const untrackedSale=await send('POST','/api/shops/'+a.id+'/bills',bill([{description:untracked.name,quantity:'1.5',unitPriceMinor:2500,productId:untracked.id}]),cashier,randomUUID());
  assert.equal(untrackedSale.statusCode,201,untrackedSale.body); // Untracked catalog items still allow fractional services.
  const fractional=await send('POST','/api/shops/'+a.id+'/bills',bill([{description:original.name,quantity:'1.5',unitPriceMinor:3000,productId:pid}]),cashier,randomUUID());
  assert.equal(fractional.statusCode,422,fractional.body);
  // A weighed product has ONE stock balance measured in grams, even when priced per kg.
  const weighed=await send('POST',path,{
    name:'মরিয়ম খেজুর',sku:'DATES',unitPriceMinor:80000,active:true,
    trackStock:true,unitCode:'KG',initialStockQuantity:'5'
  },a.cookie);
  assert.equal(weighed.statusCode,201,weighed.body);
  const datesId=weighed.json().id;
  const datesBefore=await send('GET',path,undefined,a.cookie);
  const datesEntry=datesBefore.json().products.find((p:{id:string})=>p.id===datesId);
  assert.equal(datesEntry.unitCode,'KG');
  assert.equal(datesEntry.stockOnHand,5000);
  const datesBill=bill([{description:'মরিয়ম খেজুর',quantity:'0.100',unitPriceMinor:80000,productId:datesId}]);
  const datesKey=randomUUID();
  const datesSale=await send('POST','/api/shops/'+a.id+'/bills',datesBill,cashier,datesKey);
  assert.equal(datesSale.statusCode,201,datesSale.body);
  assert.equal((await send('POST','/api/shops/'+a.id+'/bills',datesBill,cashier,datesKey)).statusCode,200);
  const datesReceipt=await send('GET','/api/shops/'+a.id+'/bills/'+datesSale.json().id+'/receipt',undefined,a.cookie);
  assert.equal(datesReceipt.statusCode,200,datesReceipt.body);
  assert.equal(datesReceipt.json().lines[0].unitCode,'KG');
  assert.equal(datesReceipt.json().lines[0].quantity,'0.100');
  assert.equal(datesReceipt.json().lines[0].lineTotalMinor,8000);
  const datesAfter=await send('GET',path,undefined,a.cookie);
  assert.equal(datesAfter.json().products.find((p:{id:string})=>p.id===datesId).stockOnHand,4900);
  const datesOver=await send('POST','/api/shops/'+a.id+'/bills',
    bill([{description:'মরিয়ম খেজুর',quantity:'5',unitPriceMinor:80000,productId:datesId}]),cashier,randomUUID());
  assert.equal(datesOver.statusCode,409,datesOver.body);
  const datesVoid=await send('POST','/api/shops/'+a.id+'/bills/'+datesSale.json().id+'/void',{reason:'বিক্রয় বাতিল'},a.cookie);
  assert.equal(datesVoid.statusCode,200,datesVoid.body);
  const datesRestored=await send('GET',path,undefined,a.cookie);
  assert.equal(datesRestored.json().products.find((p:{id:string})=>p.id===datesId).stockOnHand,5000);
  const afterFree=await send('GET',path,undefined,a.cookie);
  assert.equal(afterFree.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,11);
  const changed=await send('PATCH',path+'/'+pid,{name:'ট্র্যাকড পানি (নতুন)',sku:'WATER',unitPriceMinor:9000,active:true,trackStock:true},a.cookie);
  assert.equal(changed.statusCode,200,changed.body);
  const receipt=await send('GET','/api/shops/'+a.id+'/bills/'+invId+'/receipt',undefined,a.cookie);
  assert.equal(receipt.statusCode,200);
  assert.equal(receipt.json().lines[0].description,original.name);
  assert.equal(receipt.json().lines[0].unitPriceMinor,3000);
  const voidPath='/api/shops/'+a.id+'/bills/'+invId+'/void';
  assert.equal((await send('POST',voidPath,{reason:'বাতিল বিক্রি'},cashier)).statusCode,403);
  const voided=await send('POST',voidPath,{reason:'সংশোধনের জন্য বাতিল'},a.cookie);
  assert.equal(voided.statusCode,200,voided.body);
  const again=await send('POST',voidPath,{reason:'সংশোধনের জন্য বাতিল'},a.cookie);
  assert.equal(again.statusCode,200,again.body);
  assert.equal(again.json().alreadyVoided,true);
  const afterVoid=await send('GET',path,undefined,a.cookie);
  assert.equal(afterVoid.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,13);
  const historyAfter=await send('GET',path+'/'+pid+'/stock-history',undefined,a.cookie);
  assert.equal(historyAfter.json().movements.filter((m:{kind:string})=>m.kind==='VOID').length,1);

  // Per-product tracking can be disabled even with 13 pieces on hand.
  // While OFF, sales remain possible with no stock movement; re-enable retains the last count.
  const off=await send('PATCH',path+'/'+pid,{name:'ট্র্যাকড পানি (নতুন)',sku:'WATER',unitPriceMinor:9000,active:true,trackStock:false},a.cookie);
  assert.equal(off.statusCode,200,off.body);
  const whileOff=await send('POST','/api/shops/'+a.id+'/bills',bill([{description:'ট্র্যাকড পানি (নতুন)',quantity:'20',unitPriceMinor:9000,productId:pid}]),cashier,randomUUID());
  assert.equal(whileOff.statusCode,201,whileOff.body);
  const offSnapshot=await send('GET',path,undefined,a.cookie);
  assert.equal(offSnapshot.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,13);
  assert.equal(offSnapshot.json().products.find((p:{id:string})=>p.id===pid).trackStock,false);
  const offHistory=await send('GET',path+'/'+pid+'/stock-history',undefined,a.cookie);
  assert.equal(offHistory.json().movements.filter((m:{kind:string})=>m.kind==='SALE').length,1);
  const backOn=await send('PATCH',path+'/'+pid,{name:'ট্র্যাকড পানি (নতুন)',sku:'WATER',unitPriceMinor:9000,active:true,trackStock:true},a.cookie);
  assert.equal(backOn.statusCode,200,backOn.body);
  const backSnapshot=await send('GET',path,undefined,a.cookie);
  assert.equal(backSnapshot.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,13);
  assert.equal(backSnapshot.json().products.find((p:{id:string})=>p.id===pid).trackStock,true);
  // Cashier cannot change tracking state.
  assert.equal((await send('PATCH',path+'/'+pid,{name:'ট্র্যাকড পানি (নতুন)',sku:'WATER',unitPriceMinor:9000,active:true,trackStock:false},cashier)).statusCode,403);

  const oversell=await send('POST','/api/shops/'+a.id+'/bills',bill([{description:'ট্র্যাকড পানি (নতুন)',quantity:'20',unitPriceMinor:9000,productId:pid}]),cashier,randomUUID());
  assert.equal(oversell.statusCode,409,oversell.body);
  assert.match(oversell.json().message,/১৩|13/);
  const competing=await send('POST',path,{...productInput,manufacturerBarcodes:[],name:'সীমিত স্টক',sku:'WATER-LIMITED',initialStockPieces:10},a.cookie);
  assert.equal(competing.statusCode,201,competing.body);
  const cpath='/api/shops/'+a.id+'/bills';
  const in1=bill([{description:'সীমিত স্টক',quantity:'7',unitPriceMinor:3000,productId:competing.json().id}]);
  const concurrent=await Promise.all([
    send('POST',cpath,in1,cashier,randomUUID()),
    send('POST',cpath,in1,a.cookie,randomUUID())
  ]);
  assert.deepEqual(concurrent.map(x=>x.statusCode).sort(),[201,409]);
  const latest=await send('GET',path,undefined,a.cookie);
  assert.equal(latest.json().products.find((p:{id:string})=>p.id===competing.json().id).stockOnHand,3);
  const rls=await scopedTx(b.id,async tx=>tx.query('SELECT id FROM stock_movements WHERE product_id=$1',[pid]));
  assert.equal(rls.rowCount,0);
  const activeRls=await ownerDb.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='stock_movements'");
  assert.equal(activeRls.rows[0].relrowsecurity,true);
  assert.equal(activeRls.rows[0].relforcerowsecurity,true);
});
