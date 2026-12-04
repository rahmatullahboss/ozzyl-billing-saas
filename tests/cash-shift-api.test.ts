import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {assertV11FreshStorefrontQa} from './v11-fresh-storefront-qa-identity.js';

test('G03 cash shifts: isolated cashier attribution, drawer paid-out, close snapshot, idempotency and RLS',{
  skip:process.env.OZZYL_INTEGRATION_QA!=='1'
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerURL=new URL(config.ownerUrl),appURL=new URL(config.databaseUrl);
  assert.equal(config.production,false);
  if(process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'){
    assertV11FreshStorefrontQa(ownerURL,appURL);
  }else{
    for(const url of [ownerURL,appURL]){
      assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'55492');
      assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
    }
  }
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const app=await buildApp();await app.ready();
  const ownerDB=new pg.Client({connectionString:ownerURL.toString()});
  const runtimeDB=new pg.Client({connectionString:appURL.toString()});
  await ownerDB.connect();await runtimeDB.connect();
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  try{
    async function member(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
        VALUES($1,$2,$3,'TEST',now())`,[id,'shift-'+tag+'-'+label+'@example.invalid',label]);
      await ownerDB.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '2 hours')`,[sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,ownerId:string){
      const id=randomUUID();
      await ownerDB.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
        VALUES($1,$2,$3,$4,now()+interval '30 days')`,
        [id,'shift-'+tag+'-'+label,label,ownerId]);
      await ownerDB.query(`INSERT INTO memberships(shop_id,user_id,role,active)
        VALUES($1,$2,'OWNER',true)`,[id,ownerId]);
      return id;
    }
    const owner=await member('owner'),cashier=await member('cashier'),
      foreign=await member('foreign');
    const a=await shop('A',owner.id),b=await shop('B',foreign.id);
    await ownerDB.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'CASHIER',true)`,[a,cashier.id]);
    const send=(person:{cookie:string},shopId:string,method:'GET'|'POST'|'PUT',
      route:string,body?:unknown,key?:string)=>app.inject({
      method,url:'/api/shops/'+shopId+route,
      headers:{cookie:person.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
      ...(body===undefined?{}:{payload:body as object})
    });
    assert.equal((await app.inject({method:'GET',url:'/api/shops/'+a+'/cash-shifts/current'})).statusCode,401);
    assert.equal((await send(foreign,a,'GET','/cash-shifts/current')).statusCode,403);

    // A merchant that never enabled Cash Shift continues normal CASH billing
    // without a noisy unassigned drawer audit on every old-style sale.
    const legacySale=await send(foreign,b,'POST','/bills',{
      customer:{name:'Legacy cash sale',phone:'01712345678'},
      lines:[{description:'Ordinary no-shift service',quantity:'1',unitPriceMinor:500}],
      payments:[{method:'CASH',amountMinor:500}]
    },randomUUID());
    assert.equal(legacySale.statusCode,201,legacySale.body);
    assert.equal((await ownerDB.query(`SELECT COUNT(*)::int AS n FROM audit_events
      WHERE shop_id=$1 AND action='CASH_DRAWER_UNASSIGNED'`,[b])).rows[0].n,0);

    assert.equal((await send(cashier,a,'GET','/cash-shifts/current')).json().shift,null);
    assert.equal((await send(cashier,a,'POST','/cash-shifts/open',{openingFloatMinor:'10000'})).statusCode,422);
    const openKey=randomUUID(),openBody={openingFloatMinor:'10000'};
    const openPair=await Promise.all([
      send(cashier,a,'POST','/cash-shifts/open',openBody,openKey),
      send(cashier,a,'POST','/cash-shifts/open',openBody,openKey)
    ]);
    assert.deepEqual(openPair.map(r=>r.statusCode).sort(),[200,201],openPair.map(r=>r.body).join('\n'));
    const cashierShift=openPair[0].json().shiftId as string;
    assert.equal(openPair[0].json().shiftId,openPair[1].json().shiftId);
    assert.equal((await send(cashier,a,'POST','/cash-shifts/open',{openingFloatMinor:'1'},openKey)).statusCode,409);
    assert.equal((await send(cashier,a,'POST','/cash-shifts/open',openBody,randomUUID())).statusCode,409);
    assert.equal((await send(foreign,b,'GET','/cash-shifts/'+cashierShift)).statusCode,404);
    const ownerOpen=await send(owner,a,'POST','/cash-shifts/open',
      {openingFloatMinor:'100'},randomUUID());
    assert.equal(ownerOpen.statusCode,201,ownerOpen.body);
    const ownerShift=ownerOpen.json().shiftId as string;
    assert.equal((await send(cashier,a,'GET','/cash-shifts/'+ownerShift)).statusCode,404);
    assert.equal((await send(owner,a,'GET','/cash-shifts/'+cashierShift)).statusCode,200);
    assert.equal((await send(owner,a,'GET','/cash-shifts')).json().shifts.length,2);
    assert.equal((await send(cashier,a,'GET','/cash-shifts')).json().shifts.length,1);

    const policy=await send(owner,a,'PUT','/walk-in-policy',{enabled:true});
    assert.equal(policy.statusCode,200,policy.body);
    const bill={customer:null,lines:[{description:'Shift QA sale',quantity:'1',unitPriceMinor:10000}],
      payments:[{method:'CASH',amountMinor:7000},{method:'MANUAL_BANK',amountMinor:3000}]};
    const billKey=randomUUID();
    const sale=await send(cashier,a,'POST','/bills',bill,billKey);
    assert.equal(sale.statusCode,201,sale.body);
    assert.equal((await send(cashier,a,'POST','/bills',bill,billKey)).statusCode,200);
    const afterSale=await send(cashier,a,'GET','/cash-shifts/current');
    assert.equal(afterSale.statusCode,200,afterSale.body);
    assert.equal(afterSale.json().shift.expectedCashMinor,'17000');
    assert.equal(afterSale.json().shift.collectedCashMinor,'7000');
    assert.equal(afterSale.json().events.length,1);
    assert.equal(afterSale.json().events[0].kind,'CASH_SALE');
    assert.equal(afterSale.json().events[0].amountMinor,'7000');
    // Even a direct DB writer cannot reclassify manual bank as actual cash,
    // forge the payment amount, or book a cashier-only till top-up.
    const bank=await ownerDB.query(`SELECT id FROM invoice_payments WHERE shop_id=$1
      AND invoice_id=$2 AND method='MANUAL_BANK'`,[a,sale.json().id]);
    const actualCash=await ownerDB.query(`SELECT id FROM invoice_payments WHERE shop_id=$1
      AND invoice_id=$2 AND method='CASH'`,[a,sale.json().id]);
    assert.equal(bank.rowCount,1);assert.equal(actualCash.rowCount,1);
    const insertEvent=(kind:string,minor:string,paymentId:string,actorId=cashier.id)=>
      ownerDB.query(`INSERT INTO cash_drawer_events(
        shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
        amount_minor,invoice_payment_id)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [a,cashierShift,cashier.id,actorId,kind,minor,paymentId]);
    await assert.rejects(
      insertEvent('CASH_SALE','3000',bank.rows[0].id),
      /does not match original cash payment evidence/);
    await assert.rejects(
      insertEvent('CASH_SALE','6999',actualCash.rows[0].id),
      /does not match original cash payment evidence/);
    await assert.rejects(ownerDB.query(`INSERT INTO cash_drawer_events(
      shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
      amount_minor,invoice_payment_id)
      VALUES($1,$2,$3,$3,'CASH_SALE',7000,$4)`,
      [a,ownerShift,owner.id,actualCash.rows[0].id]),
      /does not match original cash payment evidence/);
    await assert.rejects(ownerDB.query(`INSERT INTO cash_drawer_events(
      shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
      amount_minor,reason)
      VALUES($1,$2,$3,$3,'CASH_REFUND',500,'Unverified refund claim')`,
      [a,ownerShift,owner.id]),/requires matching physical payout evidence/);
    await assert.rejects(ownerDB.query(`INSERT INTO cash_drawer_events(
      shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
      amount_minor,reason) VALUES($1,$2,$3,$3,'CASH_TOPUP',100,'Unapproved cashier topup')`,
      [a,cashierShift,cashier.id]),/requires active shop owner/);


    // Tracked-order initial cash and later collection must be attributed
    // to the ACTUAL receiving actor's shift, and mobile/bank never count.
    const stored=await send(owner,a,'POST','/products',{
      name:'Shift tracked stock '+tag,sku:'SHIFT-'+tag,unitPriceMinor:10000,
      active:true,trackStock:true,initialStockPieces:10,unitCode:'PCS'
    });
    assert.equal(stored.statusCode,201,stored.body);
    const productId=stored.json().id as string;
    const day=new Date().toISOString().slice(0,10);
    const tracked=await send(owner,a,'POST','/orders',{
      customer:{name:'Shift QA Tracked',phone:'01712345678'},
      lines:[{description:'Shift tracked stock '+tag,quantity:'1',unitPriceMinor:10000,
        productId,requiresDelivery:true}],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
      initialPayments:[{method:'CASH',amountMinor:2000,receivedOn:day}]
    },randomUUID());
    assert.equal(tracked.statusCode,201,tracked.body);
    const invoiceId=tracked.json().order.invoiceId as string;
    const laterPay={method:'CASH',amountMinor:3000,receivedOn:day};
    const laterKey=randomUUID();
    const laterCash=await send(owner,a,'POST','/orders/'+invoiceId+'/payments',laterPay,laterKey);
    assert.equal(laterCash.statusCode,200,laterCash.body);
    assert.equal((await send(owner,a,'POST','/orders/'+invoiceId+'/payments',laterPay,laterKey)).statusCode,200);
    assert.equal((await send(owner,a,'POST','/orders/'+invoiceId+'/payments',
      {method:'MANUAL_BANK',amountMinor:5000,receivedOn:day},randomUUID())).statusCode,200);
    const ownerCash=await send(owner,a,'GET','/cash-shifts/'+ownerShift);
    assert.equal(ownerCash.statusCode,200,ownerCash.body);
    assert.equal(ownerCash.json().shift.expectedCashMinor,'5100');
    assert.equal(ownerCash.json().shift.collectedCashMinor,'5000');
    assert.equal(ownerCash.json().events.length,2);
    assert.ok(ownerCash.json().events.every((event:{kind:string})=>event.kind==='CASH_COLLECTION'));
    assert.equal((await send(cashier,a,'GET','/cash-shifts/'+ownerShift)).statusCode,404);
    const adjustment={kind:'CASH_TOPUP',amountMinor:'1000',
      reason:'Owner replenished change',reference:'FLOAT-'+tag};
    assert.equal((await send(cashier,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      adjustment,randomUUID())).statusCode,403);
    const adjustKey=randomUUID();
    const topup=await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      adjustment,adjustKey);
    assert.equal(topup.statusCode,201,topup.body);
    assert.equal((await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      adjustment,adjustKey)).statusCode,200);
    assert.equal((await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      {...adjustment,amountMinor:'1'},adjustKey)).statusCode,409);
    const paidOut=await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      {kind:'CASH_PAID_OUT',amountMinor:'300',
        reason:'Owner bought change materials',reference:null},randomUUID());
    assert.equal(paidOut.statusCode,201,paidOut.body);
    assert.equal((await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      {kind:'CASH_PAID_OUT',amountMinor:'20000',
        reason:'Exceeds drawer stock',reference:null},randomUUID())).statusCode,422);
    const details=await send(cashier,a,'GET','/cash-shifts/'+cashierShift);
    assert.equal(details.json().shift.expectedCashMinor,'17700');
    assert.equal(details.json().shift.eventCount,'3');

    const closeKey=randomUUID(),closeBody={countedCashMinor:'17500',closingNote:'Cashier counted notes and coins'};
    const pair=await Promise.all([
      send(cashier,a,'POST','/cash-shifts/'+cashierShift+'/close',closeBody,closeKey),
      send(cashier,a,'POST','/cash-shifts/'+cashierShift+'/close',closeBody,closeKey)
    ]);
    assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join('\n'));
    assert.equal(pair[0].json().status,'CLOSED');
    assert.equal(pair[0].json().expectedCashMinor,'17700');
    assert.equal(pair[0].json().varianceMinor,'-200');
    assert.equal(pair[0].json().result,'SHORT');
    assert.equal((await send(cashier,a,'POST','/cash-shifts/'+cashierShift+'/close',
      {...closeBody,countedCashMinor:'0'},closeKey)).statusCode,409);
    assert.equal((await send(cashier,a,'POST','/cash-shifts/'+cashierShift+'/close',
      closeBody,randomUUID())).statusCode,409);
    assert.equal((await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/adjustments',
      adjustment,randomUUID())).statusCode,409);
    const closed=await send(cashier,a,'GET','/cash-shifts/'+cashierShift);
    assert.equal(closed.json().shift.varianceMinor,'-200');

    // Old checkout must still work when no shift exists; audit marks as unassigned.
    const later=await send(cashier,a,'POST','/bills',bill,randomUUID());
    assert.equal(later.statusCode,201,later.body);
    assert.equal((await send(cashier,a,'GET','/cash-shifts/current')).json().shift,null);
    assert.equal((await ownerDB.query(`SELECT COUNT(*)::int AS n FROM cash_drawer_events
      WHERE shop_id=$1 AND shift_id=$2`,[a,cashierShift])).rows[0].n,3);
    assert.equal((await ownerDB.query(`SELECT COUNT(*)::int AS n FROM audit_events
      WHERE shop_id=$1 AND action='CASH_DRAWER_UNASSIGNED'`,[a])).rows[0].n,1);

    // The DB trigger must reject even a privileged direct attempt to insert a
    // later payment into a historically CLOSED shift.
    const latePayment=await ownerDB.query(`SELECT id FROM invoice_payments
      WHERE shop_id=$1 AND invoice_id=$2 AND method='CASH'`,[a,later.json().id]);
    assert.equal(latePayment.rowCount,1);
    await assert.rejects(ownerDB.query(`INSERT INTO cash_drawer_events(
      shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
      amount_minor,invoice_payment_id) VALUES($1,$2,$3,$3,'CASH_SALE',7000,$4)`,
      [a,cashierShift,cashier.id,latePayment.rows[0].id]),/Cash drawer shift is not open/);

    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[b]);
      const leakage=await runtimeDB.query('SELECT COUNT(*)::int AS n FROM cash_shifts WHERE id=$1',[cashierShift]);
      assert.equal(leakage.rows[0].n,0);
      assert.equal((await runtimeDB.query('SELECT COUNT(*)::int AS n FROM cash_drawer_events WHERE shop_id=$1',[a])).rows[0].n,0);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[a]);
      await assert.rejects(runtimeDB.query(`UPDATE cash_drawer_events
        SET amount_minor=1 WHERE shop_id=$1 AND shift_id=$2`,[a,cashierShift]),/permission denied/);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    await assert.rejects(ownerDB.query(`UPDATE cash_shifts SET status='OPEN',closed_at=NULL
      WHERE shop_id=$1 AND id=$2`,[a,cashierShift]),/Closed cash shifts are immutable/);
  }finally{
    await app.close();await ownerDB.end();await runtimeDB.end();
  }
});
